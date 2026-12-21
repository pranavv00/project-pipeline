import {
  createAgentRunner,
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
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { migrate, openDb, seedDemo, type Db } from "@studio/db";
import { graphReader } from "./research/graph";
import { bindPublisher } from "./publishing/publisher";
import { openObjectStore, type ObjectStore } from "@studio/storage";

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
  sources: readonly ResearchSource[];
  store: ObjectStore;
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

/** Build the worker or CLI runtime, allowing tests to inject offline services. */
export async function createRuntime(
  env: Record<string, string | undefined>,
  overrides: Partial<Omit<Runtime, "close">> = {},
): Promise<Runtime> {
  const config = overrides.config ?? loadConfig(env);
  const log = overrides.log ?? createLogger();
  const clock = overrides.clock ?? systemClock;

  const db = overrides.db ?? (await openDb({ databaseUrl: config.databaseUrl }));
  if (!overrides.db) {
    await migrate(db);
    await seedDemo(db);
  }

  const store = overrides.store ?? openObjectStore(config);
  // Non-publishing commands (including the emergency stop) work even if the vault is down.
  let publisher = overrides.publisher;
  const getPublisher = () => (publisher ??= bindPublisher(db, clock, store, config, env));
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
    sources,
    whisperModel: env.WHISPER_MODEL,
    store,
    get publisher() {
      return getPublisher();
    },
    close: () => (overrides.db ? Promise.resolve() : db.close()),
  };
}
