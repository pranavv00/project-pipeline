import { changeVariant } from "./variants";
import { loadConfig, type Clock, type VideoId, type AccountId } from "@studio/core";
import { getAccount, listPublications, publisherHeartbeat, type Db } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { FakeChannel } from "./fake";
import { live } from "./live";
import { checkHealth, publish } from "./service";
import { schedule, pull, move } from "./scheduler";
import type { Context } from "./contracts";
import type { Clients } from "./vault";
import type { Http } from "./http";

export { DeliveryPackage, prepareDelivery } from "./contracts";
export { consent, type Clients } from "./vault";
export { FakeChannel } from "./fake";

export interface Options {
  db: Db;
  clock: Clock;
  store: ObjectStore;
  project?: string;
  uploads?: number;
  units?: number;
  posts?: number;
  clients?: Clients;
  http?: Http;
  previousKeys?: string[];
  dryRun?: boolean;
}

/** Dry runs can be forced even on a live host. Only the process setting can opt in. */
export function createPublisher(options: Options) {
  const mode = options.dryRun
    ? "dry_run"
    : loadConfig({ PUBLISH_MODE: process.env.PUBLISH_MODE }).publishMode;
  // https://developers.google.com/youtube/v3/determine_quota_cost
  // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/
  const c: Context = {
    db: options.db,
    clock: options.clock,
    store: options.store,
    mode,
    project: options.project ?? "default",
    uploads: options.uploads ?? 100,
    units: options.units ?? 10000,
    posts: options.posts ?? 50,
  };
  if (mode === "dry_run" && options.store.kind !== "disk")
    throw new Error("Dry runs need offline storage");
  const fake =
    mode === "dry_run"
      ? { youtube: new FakeChannel(c.clock), instagram: new FakeChannel(c.clock) }
      : undefined;
  const real = fake
    ? undefined
    : live(c, options.http ?? fetch, options.clients ?? {}, options.previousKeys);
  const adapters = fake ?? real!;
  return {
    mode,
    fake,
    connect: real?.connect,
    rotate: real?.rotate,
    changeVariant: (testId: string, phase: 0 | 1) =>
      changeVariant(c, adapters.youtube, testId, phase),
    schedule: (id: VideoId) => schedule(c, id),
    pull: (id: VideoId) => pull(c, id),
    move: (key: string, slot?: Date) => move(c, key, slot),
    publish: (key: string) => publish(c, adapters, key),
    checkHealth: (id: AccountId) => checkHealth(c, adapters, id),
    discovery: (id: AccountId) => async (username: string) => {
      const a = await getAccount(c.db, id);
      if (a.platform !== "instagram" || a.mode !== mode) throw new Error("Wrong discovery account");
      return adapters.instagram.discover(a, username);
    },
    async stats(id: AccountId, post: string) {
      const a = await getAccount(c.db, id);
      if (a.mode !== mode) throw new Error("Account mode mismatch");
      return adapters[a.platform].stats(a, post);
    },
    async tick() {
      await publisherHeartbeat(c.db, mode, c.clock.now());
      const outcomes = [];
      for (const p of await listPublications(c.db)) {
        if (p.mode === mode && !["confirmed", "cancelled", "failed"].includes(p.status))
          outcomes.push(await publish(c, adapters, p.idempotency_key, true));
      }
      return outcomes;
    },
  };
}
export { simulate } from "./simulation";
