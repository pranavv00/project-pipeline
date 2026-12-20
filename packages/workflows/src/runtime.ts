import {
  createAgentRunner,
  createEmbedder,
  fixtureSources,
  liveSources,
  type AgentRunner,
  type ResearchSource,
} from "@studio/agents";
import {
  createLogger,
  loadConfig,
  systemClock,
  type Clock,
  type Config,
  type Embedder,
  type Logger,
} from "@studio/core";
import { migrate, openDb, seedDemo, type Db } from "@studio/db";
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
  sources: readonly ResearchSource[];
  store: ObjectStore;
  close(): Promise<void>;
}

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

  return {
    config,
    db,
    log,
    clock,
    agents: overrides.agents ?? createAgentRunner(config, { db, clock }),
    embedder: overrides.embedder ?? createEmbedder(env),
    // Live Instagram research needs the publisher's token-holding reader, which arrives with M4.
    sources:
      overrides.sources ?? (config.sourcesMode === "live" ? liveSources() : fixtureSources()),
    store: overrides.store ?? openObjectStore(config),
    close: () => (overrides.db ? Promise.resolve() : db.close()),
  };
}
