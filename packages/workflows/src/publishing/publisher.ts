import type { Clock, Config } from "@studio/core";
import type { Db } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { createPublisher, clientsFromEnv } from "@studio/publisher";

/** Bind one account vault and fake channel history to the lifetime of the worker. */
export function bindPublisher(
  db: Db,
  clock: Clock,
  store: ObjectStore,
  config: Config,
  env: Record<string, string | undefined>,
  previousKeys?: string[],
) {
  return createPublisher({
    db,
    clock,
    store,
    mode: config.publishMode,
    clients: clientsFromEnv(env),
    project: env.GOOGLE_PROJECT_ID || "default",
    env,
    previousKeys,
  });
}
