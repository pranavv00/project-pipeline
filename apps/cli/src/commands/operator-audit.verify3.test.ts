// Third verification pass: operator CLI and dashboard server-action checks.
// https://vitest.dev/api/
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import {
  DEMO_BRAND_ID,
  applyVideoEvent,
  getAccount,
  getVideo,
  listPublications,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "../../../../packages/storage/src/index";
import { createRuntime, runPublishing, type Runtime } from "@studio/workflows";
import { arrival, fixture } from "../../../../packages/publisher/src/simulation";
import { temporary } from "../../../../packages/media/src/ffmpeg/run";
import { setup } from "../../../../packages/workflows/src/pipeline/fixture";
import { runDay } from "./run-day";
import { releaseCommand } from "./release";

let db: Db;
let dir: string;
let size: number;
let rt: Runtime;
const clock = new ManualClock("2026-12-21T08:00:00Z");
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "op-audit-v3-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  clock.set("2026-12-21T08:00:00Z");
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, publishing_waits, research_runs, candidates, topic_locks, media_owners CASCADE; UPDATE brands SET autonomy_mode='approve_all'",
  );
  await setPublishingPaused(db, false, clock.now());
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

it("run-day refuses PUBLISH_MODE=live before running any stage", async () => {
  const liveConfig = { ...rt.config, publishMode: "live" as const };
  const out = vi.fn();
  const fail = vi.fn(() => 1);
  const code = await runDay({
    rt: { ...rt, config: liveConfig },
    args: [],
    values: { brand: "demo", "approve-held": true },
    out,
    fail,
  });
  expect(code).toBe(1);
  expect(fail).toHaveBeenCalledWith(expect.stringMatching(/refuses PUBLISH_MODE=live/));
  expect((await db.query("SELECT 1 FROM videos")).rows).toEqual([]);
  expect((await db.query("SELECT 1 FROM publications")).rows).toEqual([]);
});

it("run-day --approve-held never publishes a video without a stored review and never approves sensitive_topic", () =>
  temporary(async (workDir) => {
    const s = await setup(workDir, [], false);
    try {
      await s.rt.db.query("UPDATE videos SET sensitive=true WHERE id=$1", [s.id]);
      const out = vi.fn();
      const fail = vi.fn(() => 1);
      const code = await runDay(
        {
          rt: s.rt,
          args: [],
          values: { brand: "demo", day: "2026-12-21", "approve-held": true, limit: "2" },
          out,
          fail,
        },
        s.options,
      );
      // The planted sensitive_topic hold is not auto-approved. That is the gate working, so the day did not fail.
      expect(code).toBe(0);
      const pubs = await listPublications(s.rt.db);
      expect(pubs.length).toBeGreaterThan(0);
      for (const pub of pubs) {
        const reviews = (
          await s.rt.db.query("SELECT 1 FROM reviews WHERE video_id=$1 AND verdict='pass'", [
            pub.video_id,
          ])
        ).rows;
        expect(reviews.length).toBeGreaterThan(0);
      }
      const held = await getVideo(s.rt.db, s.id);
      expect(held?.state).toBe("needs_human");
      expect(await listPublications(s.rt.db, s.id)).toEqual([]);
    } finally {
      await s.rt.db.close();
    }
  }));

it("CLI release --platform refuses unknown uploads, paused accounts, and when the kill switch is on", async () => {
  const id = await arrival(db, clock, size);
  rt.publisher.fake!.youtube.script.push("timeout_absent");
  await runPublishing(rt, id, wake);
  const out = vi.fn();
  const fail = vi.fn(() => 1);
  await expect(
    releaseCommand.run({
      rt,
      args: [id],
      values: { platform: "youtube" },
      out,
      fail,
    }),
  ).rejects.toThrow(/not eligible/);

  const id2 = await arrival(db, clock, size, 2);
  rt.publisher.fake!.youtube.script.push("auth");
  await runPublishing(rt, id2, wake);
  const yt = (await listPublications(db, id2))[0]!;
  expect((await getAccount(db, yt.account_id)).status).toBe("paused");
  await expect(
    releaseCommand.run({
      rt,
      args: [id2],
      values: { platform: "youtube" },
      out,
      fail,
    }),
  ).rejects.toThrow(/not eligible/);

  await db.query("UPDATE accounts SET status='active', status_reason=NULL WHERE id=$1", [
    yt.account_id,
  ]);
  await setPublishingPaused(db, true, clock.now());
  await expect(
    releaseCommand.run({
      rt,
      args: [id2],
      values: { platform: "youtube" },
      out,
      fail,
    }),
  ).rejects.toThrow(/not eligible/);
  expect((await getVideo(db, id2))?.state).toBe("published");
  expect(DEMO_BRAND_ID).toBeTruthy();
  await applyVideoEvent(db, id2, { type: "metrics_collected" }, { actor: "test" }).catch(
    () => undefined,
  );
});
