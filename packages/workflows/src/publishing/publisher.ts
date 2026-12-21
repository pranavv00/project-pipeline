import type { Clock, Config } from "@studio/core";
import type { Db } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { createPublisher, type Clients } from "../../../publisher/src/index";
import { live } from "../../../publisher/src/live";
import { publish } from "../../../publisher/src/service";

/** Bind one account vault and fake channel history to the lifetime of the worker. */
export function bindPublisher(
  db: Db,
  clock: Clock,
  store: ObjectStore,
  config: Config,
  env: Record<string, string | undefined>,
) {
  function redirect(name: string) {
    const value = env[name]?.trim();
    if (!value) throw new Error(name + " is required when OAuth credentials are configured");
    return value;
  }
  const clients: Clients = {};
  if (env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET)
    clients.youtube = {
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirectUri: redirect("GOOGLE_OAUTH_REDIRECT_URI"),
    };
  if (env.META_APP_ID && env.META_APP_SECRET)
    clients.instagram = clients.discovery = {
      clientId: env.META_APP_ID,
      clientSecret: env.META_APP_SECRET,
      redirectUri: redirect("META_REDIRECT_URI"),
    };
  const options = {
    db,
    clock,
    store,
    clients,
    project: env.GOOGLE_PROJECT_ID || "default",
    uploads: 100,
    units: 10000,
    posts: 50,
  };
  const publisher = createPublisher({ ...options, dryRun: config.publishMode === "dry_run" });
  if (publisher.mode !== config.publishMode)
    throw new Error("Publisher mode must match PUBLISH_MODE");
  // tick() scans every brand. Use its per-key implementation for due checks and
  // stale claims so another workflow's timers can never authorize this dispatch.
  const context = { ...options, mode: publisher.mode };
  const adapters = publisher.fake ?? live(context, fetch, clients);
  return { ...publisher, tickOne: (key: string) => publish(context, adapters, key, true) };
}
