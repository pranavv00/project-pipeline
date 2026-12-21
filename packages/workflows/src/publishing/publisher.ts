import type { Clock, Config } from "@studio/core";
import type { Db } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import {
  createPublisher,
  clientsFromEnv,
  publishingProject,
  previousVaultKeys,
} from "@studio/publisher";

/** Bind one account vault and fake channel history to the lifetime of the worker. */
export function bindPublisher(
  db: Db,
  clock: Clock,
  store: ObjectStore,
  config: Config,
  env: Record<string, string | undefined>,
  previousKeys?: string[],
  project = publishingProject(env),
) {
  return createPublisher({
    db,
    clock,
    store,
    mode: config.publishMode,
    clients: clientsFromEnv(env),
    project,
    previousKeys,
    env,
  });
}

/** Keep worker credentials behind a lazy binding so dispatch can read public settings alone. */
export function workerPublisher(
  db: Db,
  clock: Clock,
  store: ObjectStore,
  config: Config,
  env: Record<string, string | undefined>,
  override?: ReturnType<typeof bindPublisher>,
) {
  const project = override?.project ?? publishingProject(env);
  let publisher = override;
  return {
    settings: { project },
    getPublisher: () => {
      return (publisher ??= bindPublisher(
        db,
        clock,
        store,
        config,
        env,
        previousVaultKeys(env),
        project,
      ));
    },
  };
}
