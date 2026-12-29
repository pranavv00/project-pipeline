import process from "node:process";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { cp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Client, Connection } from "@temporalio/client";
import { NativeConnection } from "@temporalio/worker";
import {
  createRuntime,
  createStudioWorker,
  syncPublishingSchedules,
  syncResearchSchedules,
  startAlertDelivery,
} from "./src/index.ts";
import { PGlite } from "../db/node_modules/@electric-sql/pglite/dist/index.js";

// Db encapsulates its driver. Capture just the one construction during serial startup
// so socket clients use the same instance and the normal crash-reclaimable lock.
async function open() {
  const create = PGlite.create;
  let lite;
  try {
    PGlite.create = async function (...args) {
      lite = await create.apply(this, args);
      return lite;
    };
    const rt = await createRuntime(process.env);
    if (!lite) throw new Error("Expected an embedded database");
    return { rt, lite };
  } finally {
    PGlite.create = create;
  }
}

// https://pglite.dev/docs/pglite-socket
// https://typescript.temporal.io/api/classes/worker.Worker#shutdown
/** Run the shared Studio services in the sole embedded database owner. */
export async function start({ keys, STUDIO_SHELL_TOKEN }, Socket, port) {
  const dir = dirname(process.env.STUDIO_EMBEDDED_DIR);
  const manifest = join(dir, "running.json");
  await cp(join(import.meta.dirname, "../../brain"), join(dir, "brain"), {
    recursive: true,
    force: false,
  });
  // Dashboard runtime resolves its brain root two levels above cwd.
  const cwd = join(dir, "apps/dashboard");
  await mkdir(cwd, { recursive: true });
  // Its editors start programs from here, and keep their work two levels above cwd.
  process.env.STUDIO_CODE_DIR = join(import.meta.dirname, "../..");
  const { rt, lite } = await open();
  globalThis.studioDb = Promise.resolve(rt.db);
  const socket = new Socket({ db: lite, host: "127.0.0.1", port, maxConnections: 10 });
  await socket.start();
  const { address, namespace } = rt.config.temporal;
  const connection = await NativeConnection.connect({ address });
  const worker = await createStudioWorker(rt, connection);
  const schedules = await Connection.connect({ address });
  try {
    const client = new Client({ connection: schedules, namespace });
    await syncPublishingSchedules(client);
    await syncResearchSchedules(client, rt.db);
  } finally {
    await schedules.close();
  }
  const delivery = startAlertDelivery(rt);
  const drained = worker.run();
  let closing = false;
  void drained.then(
    () => {
      if (!closing) process.exit(1);
    },
    () => process.exit(1),
  );

  // Use access.ts's existing session registry. No shell cookie or key in process.env.
  process.env.DASHBOARD_PASSPHRASE = randomBytes(32).toString("hex");
  globalThis.studioAccess = {
    sessions: new Map([[STUDIO_SHELL_TOKEN, Number.MAX_SAFE_INTEGER]]),
    failures: 0,
    tail: Promise.resolve(),
  };
  // https://nextjs.org/docs/app/api-reference/config/next-config-js/output
  await import(pathToFileURL(join(import.meta.dirname, "../../apps/dashboard/server.js")));
  process.chdir(cwd);
  await writeFile(manifest + ".tmp", JSON.stringify({ pid: process.pid, port, address }), {
    mode: 0o600,
  });
  await rename(manifest + ".tmp", manifest);
  return async () => {
    closing = true;
    await rm(manifest, { force: true });
    worker.shutdown();
    await drained;
    await delivery();
    await connection.close();
    await socket.stop();
    await rt.close();
    for (const key of Object.values(keys)) key.fill(0);
  };
}
