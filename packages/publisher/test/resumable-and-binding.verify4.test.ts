import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import {
  DEMO_BRAND_ID,
  ensureAccount,
  publication,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { createPublisher } from "../src";
import { fixture } from "../src/simulation";
import { reviewedVideo } from "./reviewed";

let db: Db;
let dir: string;
let size: number;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const master = randomBytes(32).toString("base64");
const scope =
  "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl";

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "publisher-verify4-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  clock.set("2026-12-01T00:00:00Z");
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, review_assessments, media_owners CASCADE",
  );
  await setPublishingPaused(db, false, clock.now());
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

describe("verify4 publisher: resumable loop, kill switch, and quota retry", () => {
  // BUG: live.ts:162-196 resets `stalls = 0` whenever `next > offset` with no max-iteration cap
  // or total upload deadline. A server returning 308 advancing Range by 1 byte per PUT forces
  // body.size sequential PUT requests (tens of millions for a real MP4).
  it.fails(
    "caps YouTube resumable PUT requests when the server trickles 1 byte per 308 response",
    async () => {
      vi.stubEnv("PUBLISH_MODE", "live");
      vi.stubEnv("VAULT_KEY", master);
      const client = {
        clientId: "demo",
        clientSecret: "secret",
        redirectUri: "https://example.org/return",
      };
      let puts = 0;
      const uploadUrl = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=trickle";
      const http = vi.fn<typeof fetch>((input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes("oauth2.googleapis.com/token")) {
          return Promise.resolve(
            Response.json({
              access_token: "ya29." + "a".repeat(40),
              refresh_token: "1//" + "b".repeat(40),
              expires_in: 3600,
              scope,
            }),
          );
        }
        if (url.includes("/channels?")) {
          return Promise.resolve(
            Response.json({
              items: [{ id: "ch1", contentDetails: { relatedPlaylists: { uploads: "pl1" } } }],
            }),
          );
        }
        if (
          url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?") &&
          init?.method === "POST"
        ) {
          return Promise.resolve(
            new Response(null, { status: 200, headers: { location: uploadUrl } }),
          );
        }
        if (url === uploadUrl && init?.method === "PUT") {
          const current = puts;
          puts++;
          if (current < 100) {
            return Promise.resolve(
              new Response(null, { status: 308, headers: { range: `bytes=0-${current}` } }),
            );
          }
          return Promise.resolve(Response.json({ id: "yt-video-1" }));
        }
        if (url.includes("/playlistItems?")) {
          return Promise.resolve(Response.json({ items: [] }));
        }
        return Promise.resolve(Response.json({ items: [] }));
      });
      const store = new DiskStore(dir);
      const publisher = createPublisher({
        db,
        clock,
        store,
        clients: { youtube: client },
        http,
        mode: "live",
      });
      const yt = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
      await publisher.connect!(yt.id, "code", "state", "state");
      const id = await reviewedVideo(db, clock, size, "live");
      await publisher.schedule(id);
      const pub = (await publication(db, id + ":youtube"))!;
      clock.set(new Date(+pub.slot_at));
      await publisher.tickOne(pub.idempotency_key);
      expect(puts).toBeLessThan(50);
    },
  );

  it("stops YouTube makePublic when the kill switch turns on after private upload", async () => {
    const store = new DiskStore(dir);
    const publisher = createPublisher({ db, clock, store, mode: "dry_run" });
    const id = await reviewedVideo(db, clock, size, "dry_run");
    await publisher.schedule(id);
    const pub = (await publication(db, id + ":youtube"))!;
    clock.set(new Date(+pub.slot_at - 20 * 60_000));
    expect(await publisher.tickOne(pub.idempotency_key)).toBe("processing");
    const uploaded = (await publication(db, pub.idempotency_key))!;
    expect(uploaded.private_id).toBeTruthy();

    await setPublishingPaused(db, true, clock.now());
    clock.set(new Date(+pub.slot_at));
    expect(await publisher.tickOne(pub.idempotency_key)).toBe("held");
    const held = (await publication(db, pub.idempotency_key))!;
    expect(held.status_reason).toBe("paused");
    expect(publisher.fake!.youtube.posts.filter((p) => p.visible)).toHaveLength(0);
  });

  it("moves a quota error on YouTube makePublic without re-uploading the private video", async () => {
    const store = new DiskStore(dir);
    const publisher = createPublisher({ db, clock, store, mode: "dry_run" });
    const id = await reviewedVideo(db, clock, size, "dry_run");
    await publisher.schedule(id);
    const pub = (await publication(db, id + ":youtube"))!;
    clock.set(new Date(+pub.slot_at - 20 * 60_000));
    expect(await publisher.tickOne(pub.idempotency_key)).toBe("processing");
    const before = (await publication(db, pub.idempotency_key))!;
    const sendCount = publisher.fake!.youtube.calls.filter((c) => c === "send").length;
    expect(sendCount).toBe(1);
    expect(before.private_id).toBeTruthy();

    // Flip quota error by exhausting remaining budget units before the slot tick.
    await db.query(
      `INSERT INTO quota_ledger(scope, scope_id, kind, ref, units, at)
       VALUES ('youtube_project', 'dry:default', 'videos.update', 'exhaust', 10000, $1)`,
      [new Date(+pub.slot_at)],
    );
    clock.set(new Date(+pub.slot_at));
    expect(await publisher.tickOne(pub.idempotency_key)).toBe("moved");
    const moved = (await publication(db, pub.idempotency_key))!;
    expect(+moved.slot_at).toBeGreaterThan(+before.slot_at);
    expect(moved.private_id).toBe(before.private_id);
    expect(publisher.fake!.youtube.calls.filter((c) => c === "send")).toHaveLength(1);
  });
});
