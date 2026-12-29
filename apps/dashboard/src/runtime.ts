import { resolve } from "node:path";
import { loadConfig, systemClock } from "@studio/core";
import { migrate, openDb, seedDemo, type Db } from "@studio/db";
import { createPublisher, publishingProject, type Clients } from "@studio/publisher";
import { openObjectStore, studioDirectories } from "@studio/storage";
import { headers } from "next/headers";
import { authorize } from "./access";
import type { OAuthDeps } from "./oauth";

export const root = resolve(process.cwd(), "../..");
const { embeddedDir, objectDir } = studioDirectories(process.env, root);
const config = loadConfig(process.env);
const single = globalThis as typeof globalThis & { studioDb?: Promise<Db> };

async function connect() {
  const db = await openDb({
    databaseUrl: config.databaseUrl,
    embeddedDir,
    surface: config.surface,
  });
  try {
    await migrate(db, resolve(root, "packages/db/migrations"));
    if (!config.databaseUrl && !(await db.query("SELECT 1 FROM brands LIMIT 1")).rows.length)
      await seedDemo(db, config.surface);
    return db;
  } catch (e) {
    await db.close();
    throw e;
  }
}

/** Reuse one embedded owner across routes and development reloads. */
export async function runtime(scope: "read" | "action" = "read") {
  // Recheck each Server Action before giving it a database handle, even behind Proxy.
  if (scope === "action") {
    const requestHeaders = await headers();
    const protocol = requestHeaders.get("x-forwarded-proto") === "https" ? "https:" : "http:";
    if (authorize(requestHeaders, protocol, true) !== 200) throw new Error("Forbidden");
  }
  single.studioDb ??= connect().catch((e: unknown) => {
    delete single.studioDb;
    throw e;
  });
  return {
    db: await single.studioDb,
    clock: systemClock,
    mode: config.publishMode,
    sources: config.sourcesMode,
  };
}

/** Keep vault operations and remote identity checks inside the publisher. */
export function publisher(
  rt: Awaited<ReturnType<typeof runtime>>,
  clients: Clients = {},
  http?: typeof fetch,
) {
  return createPublisher({
    dryRun: rt.mode === "dry_run",
    db: rt.db,
    clock: rt.clock,
    store: openObjectStore(rt.mode === "live" ? config : { s3: undefined }, objectDir),
    clients,
    http,
    // The quota ledger is kept per project, so read the one the worker charges.
    project: publishingProject(),
  });
}

/** Resolve a preview through the configured object store. */
export function mediaStore() {
  return openObjectStore(config, objectDir);
}

/** Wire the OAuth round trip to this process's database, clock, settings and publisher. */
export async function oauthDeps(): Promise<OAuthDeps> {
  const rt = await runtime();
  return {
    db: rt.db,
    clock: rt.clock,
    mode: rt.mode,
    env: process.env,
    connector: (clients, http) => publisher(rt, clients, http),
  };
}
