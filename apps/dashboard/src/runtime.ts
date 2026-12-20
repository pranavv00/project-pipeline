import { resolve } from "node:path";
import { loadConfig, systemClock, type Platform } from "@studio/core";
import { migrate, openDb, seedDemo, type Db } from "@studio/db";
import { createPublisher, type Clients } from "@studio/publisher";
import { openObjectStore } from "@studio/storage";

export const root = resolve(process.cwd(), "../..");
const config = loadConfig(process.env);
const single = globalThis as typeof globalThis & { studioDb?: Promise<Db> };

async function connect() {
  const db = await openDb({
    databaseUrl: config.databaseUrl,
    embeddedDir: process.env.STUDIO_EMBEDDED_DIR || resolve(root, ".studio/pglite"),
  });
  try {
    await migrate(db, resolve(root, "packages/db/migrations"));
    if (!config.databaseUrl && !(await db.query("SELECT 1 FROM brands LIMIT 1")).rows.length)
      await seedDemo(db);
    return db;
  } catch (e) {
    await db.close();
    throw e;
  }
}

/** Reuse one embedded owner across routes and development reloads. */
export async function runtime() {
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

/** Read server-only OAuth settings for a fixed, registered callback. */
export function clientFor(platform: Platform) {
  const prefix = platform.toUpperCase();
  const clientId = process.env[prefix + "_CLIENT_ID"],
    clientSecret = process.env[prefix + "_CLIENT_SECRET"],
    redirectUri = process.env[prefix + "_REDIRECT_URI"];
  return clientId && clientSecret && redirectUri
    ? { clientId, clientSecret, redirectUri }
    : undefined;
}

/** Keep vault operations and remote identity checks inside the publisher. */
export function publisher(rt: Awaited<ReturnType<typeof runtime>>, clients: Clients = {}) {
  return createPublisher({
    dryRun: rt.mode === "dry_run",
    db: rt.db,
    clock: rt.clock,
    store: openObjectStore(
      rt.mode === "live" ? config : { s3: undefined },
      resolve(root, ".studio/objects"),
    ),
    clients,
  });
}

/** Resolve a preview through the configured object store. */
export function mediaStore() {
  return openObjectStore(config, process.env.STUDIO_OBJECT_DIR || resolve(root, ".studio/objects"));
}
