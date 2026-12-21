import {
  createAgentRunner,
  collectors,
  type Collectors,
  model,
  createOfflineRunner,
  HTTP_FIXTURES,
  createEmbedder,
  fixtureSources,
  wideFixtures,
  graphInstagram,
  instagram,
  liveSources,
  type AgentRunner,
  type ResearchSource,
} from "@studio/agents";
import {
  createLogger,
  loadConfig,
  systemClock,
  type AccountId,
  type Clock,
  type Config,
  type Embedder,
  type Logger,
} from "@studio/core";
import { failure, serviceError } from "./pipeline/failure";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { migrate, openDb, seedDemo, type Db } from "@studio/db";
import { graphReader } from "./research/graph";
import { type bindPublisher, workerPublisher } from "./publishing/publisher";
import { openObjectStore, studioDirectories, type ObjectStore } from "@studio/storage";

export { failure, serviceError } from "./pipeline/failure";

/**
 * Everything the activities need, built once per process from the environment.
 * Tests build their own with fakes; nothing below reaches for a global.
 */
export interface Runtime {
  config: Config;
  db: Db;
  log: Logger;
  clock: Clock;
  agents: AgentRunner;
  embedder: Embedder;
  whisperModel?: string;
  collectors?: Collectors;
  sources: readonly ResearchSource[];
  store: ObjectStore;
  readonly publishing: ReturnType<typeof workerPublisher>["settings"];
  readonly publisher: ReturnType<typeof bindPublisher>;
  close(): Promise<void>;
}

// Additional fit recordings travel with the new HTTP corpus so existing demos stay self-contained.
function runtimeAgents(config: Config, db: Db, clock: Clock): AgentRunner {
  const base = createAgentRunner(config, { db, clock });
  if (base.mode !== "fixture" || config.sourcesMode !== "fixture") return base;
  const fixturesDir = join(HTTP_FIXTURES, "wide");
  const files = new Set(readdirSync(join(fixturesDir, "scout")));
  const replay = createOfflineRunner({ db, clock, fixturesDir });
  return {
    mode: "fixture",
    run: (req) =>
      req.role === "scout" && files.has(req.fixtureKey + ".json") ? replay.run(req) : base.run(req),
  };
}

// Only label errors from actual I/O. A voice provider timeout is not an S3 outage.
function remoteStore(store: ObjectStore, address: string): ObjectStore {
  async function call<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      throw serviceError("object store", address, error);
    }
  }
  return {
    kind: store.kind,
    check: store.check?.bind(store),
    put: (...args) => call(() => store.put(...args)),
    putFile: (...args) => call(() => store.putFile(...args)),
    get: (...args) => call(() => store.get(...args)),
    getToFile: (...args) => call(() => store.getToFile(...args)),
    head: (...args) => call(() => store.head(...args)),
    signedUrl: (...args) => call(() => store.signedUrl(...args)),
    delete: (...args) => call(() => store.delete(...args)),
  };
}

/** Check the configured store before a command creates or approves any work. */
export async function checkStorage(rt: Runtime) {
  if (rt.store.kind !== "s3") return;
  try {
    if (rt.store.check) await rt.store.check();
    else await rt.store.head("studio-preflight");
  } catch (error) {
    throw serviceError("object store", rt.config.s3?.endpoint ?? "S3_ENDPOINT", error);
  }
}

function postgres(db: Db, address: string): Db {
  function failed(error: unknown): never {
    throw serviceError("database", address, error);
  }
  return {
    ...db,
    query: <T>(sql: string, params?: readonly unknown[]) => db.query<T>(sql, params).catch(failed),
    exec: (sql) => db.exec(sql).catch(failed),
    transaction: (fn) => db.transaction(fn).catch(failed),
  };
}

/** Build the worker or CLI runtime, allowing tests to inject offline services. */
export async function createRuntime(
  env: Record<string, string | undefined>,
  overrides: Partial<Omit<Runtime, "close">> = {},
): Promise<Runtime> {
  const config = overrides.config ?? loadConfig(env);
  const log = overrides.log ?? createLogger();
  const clock = overrides.clock ?? systemClock;

  const { embeddedDir, objectDir } = studioDirectories(env, process.cwd());
  const connection =
    overrides.db ??
    (await openDb({ databaseUrl: config.databaseUrl, embeddedDir, surface: config.surface }));
  const db =
    !overrides.db && config.databaseUrl ? postgres(connection, config.databaseUrl) : connection;
  const backing = overrides.store ?? openObjectStore(config, objectDir);
  const store =
    backing.kind === "s3" ? remoteStore(backing, config.s3?.endpoint ?? "S3_ENDPOINT") : backing;
  if (!overrides.db) {
    if (db.driver === "pglite" && store.kind === "s3")
      log.warn("Mixed setup: embedded database with remote object store (S3_ENDPOINT).");
    if (db.driver === "postgres" && store.kind === "disk")
      log.warn("Mixed setup: remote database (DATABASE_URL) with local object folder.");
    try {
      await db.query("SELECT 1");
      await migrate(db);
      // The demo seed refreshes its profile at startup. Preserve explicit collector choices.
      const saved = await db.query<{ switches: unknown }>(
        "SELECT profile->'collectors' AS switches FROM brands WHERE slug='demo'",
      );
      await seedDemo(db, config.surface);
      const switches = saved.rows[0]?.switches;
      if (switches)
        await db.query(
          "UPDATE brands SET profile=jsonb_set(profile,'{collectors}',$1::jsonb) WHERE slug='demo'",
          [JSON.stringify(switches)],
        );
    } catch (error) {
      await db.close();
      throw new Error(failure(error).detail, { cause: error });
    }
  }
  // Non-publishing commands (including the emergency stop) work even if the vault is down.
  const { settings: publishing, getPublisher } = workerPublisher(
    db,
    clock,
    store,
    config,
    env,
    overrides.publisher,
  );
  const ledger = { db, clock, project: env.GOOGLE_PROJECT_ID };
  const instagramSource: ResearchSource =
    config.publishMode === "dry_run"
      ? config.sourcesMode === "live"
        ? instagram()
        : fixtureSources().find((source) => source.kind === "instagram")!
      : config.sourcesMode === "live"
        ? graphInstagram(ledger, graphReader(ledger, store))
        : {
            kind: "instagram",
            isConfigured: (brand) => brand.profile.sources.instagramAccounts.length > 0,
            async poll(brand) {
              const account = (
                await db.query<{ id: AccountId }>(
                  "SELECT id FROM accounts WHERE brand_id=$1 AND platform='instagram' AND mode='live' AND status='active'",
                  [brand.id],
                )
              ).rows[0];
              if (!account)
                throw new Error("Connect the brand's Instagram account for Business Discovery");
              return instagram(getPublisher().discovery(account.id)).poll(brand);
            },
          };
  const collection = collectors(ledger, env);
  const sources =
    overrides.sources ??
    (config.sourcesMode === "live"
      ? liveSources(ledger, env)
      : [...fixtureSources(), ...wideFixtures()]
    ).map((source) => (source.kind === "instagram" ? instagramSource : source));
  return {
    config,
    db,
    log,
    clock,
    agents: overrides.agents ?? runtimeAgents(config, db, clock),
    embedder: overrides.embedder ?? createEmbedder(env),
    collectors: collection,
    sources:
      config.sourcesMode === "live" && !overrides.sources
        ? [...collection.withOfficial(sources), ...collection.sources]
        : sources,
    whisperModel: env.WHISPER_MODEL || model,
    store,
    publishing,
    get publisher() {
      return getPublisher();
    },
    close: () => (overrides.db ? Promise.resolve() : db.close()),
  };
}

export {
  cleanPath,
  root,
  installed,
  versions,
  failureMessage,
  watchVideo,
  publicVideo,
  type Kind,
} from "@studio/agents";
export { watchPublic } from "@studio/agents";
