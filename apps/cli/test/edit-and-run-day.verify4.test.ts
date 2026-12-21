import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ManualClock, Transcript } from "@studio/core";
import { applyVideoEvent, DEMO_BRAND_ID, getLatestArtifact, getVideo, type Db } from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { createRuntime, startFootage, type Runtime } from "@studio/workflows";
import { demoOptions } from "@studio/workflows/review-demo";
import {
  DEMO_WORDS,
  makeClip,
  patternRenderer,
  placedTranscriber,
} from "@studio/workflows/footage-testing";
import { edit } from "../src/commands/edit";
import { runDay } from "../src/commands/run-day";
import { offlineSources } from "@studio/workflows";

let db: Db;
let dir: string;
let rt: Runtime;
const clock = new ManualClock("2026-12-21T08:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "cli-verify4-"));
  db = await createTestDb();
});

beforeEach(async () => {
  clock.set("2026-12-21T08:00:00Z");
  await db.exec(
    "TRUNCATE videos, accounts, quota_ledger, alerts, review_assessments, research_runs, candidates, scout_reads, scout_polls, topic_locks CASCADE",
  );
  rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
});

afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

function capture(runtime: Runtime, values: Record<string, string | boolean | undefined>) {
  const lines: string[] = [];
  const errors: string[] = [];
  const ctx = {
    args: [],
    rt: runtime,
    values,
    out: (text: string) => lines.push(text),
    fail: (message: string) => {
      errors.push(message);
      return 1;
    },
  };
  return { ctx, lines, errors };
}

describe("verify4 cli: edit --correct holdReason, flag shadowing, and run-day hold exit codes", () => {
  // BUG: apps/cli/src/commands/edit.ts:82-99 checks only `current.state === "needs_human"`,
  // not `current.holdReason === "operator_correction"`. Running `--correct` on a `sensitive_topic`
  // hold releases it to `approved`, causing editFootage to run `prepare({ checkSensitive: false })`.
  it.fails(
    "refuses edit --correct on a sensitive_topic hold instead of releasing it",
    async () => {
      const clipPath = join(dir, "sensitive.mp4");
      await makeClip(clipPath, 13);
      const intake = await startFootage(rt, {
        brandSlug: "demo",
        file: clipPath,
        own: true,
        topic: "Health update",
        look: "editorial",
      });
      expect(intake.ok).toBe(true);
      if (!intake.ok) return;
      const sensitiveWords = DEMO_WORDS.replace(/^\S+/, "election");
      const opts = {
        transcriber: placedTranscriber(sensitiveWords, join(dir, "sens-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-sens"),
        review: demoOptions,
      };
      const first = capture(rt, { video: intake.videoId });
      await edit(first.ctx, opts);
      const held = await getVideo(db, intake.videoId);
      expect(held?.state).toBe("needs_human");
      expect(held?.holdReason).toBe("sensitive_topic");

      const transcript = Transcript.parse(
        (await getLatestArtifact(db, intake.videoId, "transcript"))!.content,
      );
      const file = join(dir, "unchanged.txt");
      await writeFile(file, transcript.words.map((w) => w.roman).join("\n") + "\n");
      const retry = capture(rt, { video: intake.videoId, correct: file });
      const status = await edit(retry.ctx, opts);
      expect(status).toBe(1);
      expect((await getVideo(db, intake.videoId))?.holdReason).toBe("sensitive_topic");
    },
    180_000,
  );

  // BUG: apps/cli/src/commands/edit.ts:59-67 returns 0 for `--words` before inspecting
  // `--correct`, silently ignoring the correction request.
  it.fails(
    "refuses supplying --words and --correct together instead of silently ignoring --correct",
    async () => {
      const clipPath = join(dir, "shadow.mp4");
      await makeClip(clipPath, 13);
      const intake = await startFootage(rt, {
        brandSlug: "demo",
        file: clipPath,
        own: true,
        topic: "Shadow check",
        look: "editorial",
      });
      expect(intake.ok).toBe(true);
      if (!intake.ok) return;
      const opts = {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "shadow-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-shadow"),
        review: demoOptions,
      };
      await edit(capture(rt, { video: intake.videoId }).ctx, opts);
      const held = await getVideo(db, intake.videoId);
      expect(held?.state).toBe("needs_human");

      const transcript = Transcript.parse(
        (await getLatestArtifact(db, intake.videoId, "transcript"))!.content,
      );
      const file = join(dir, "shadow-fix.txt");
      await writeFile(file, transcript.words.map((w) => w.roman).join("\n") + "\n");
      const both = capture(rt, { video: intake.videoId, words: true, correct: file });
      expect(await edit(both.ctx, opts)).toBe(1);
    },
    180_000,
  );

  // stale_topic is a freshness decision for the operator (reassess and release, or reject),
  // not a broken step, so run-day exits 0 (matching PROGRESS.md and docs/guide/operating.md).
  it("exits 0 when a video in run-day is held with stale_topic", async () => {
    const stale = await createVideoAt(db, "scheduled", {
      brandId: DEMO_BRAND_ID,
      topic: "Already stale topic",
    });
    await applyVideoEvent(
      db,
      stale,
      { type: "escalated", reason: "stale_topic" },
      { actor: "publisher", at: clock.now(), detail: "expired" },
    );
    const { ctx } = capture(rt, { brand: "demo", day: "2026-12-21", limit: "1" });
    // Pre-seed a completed research run pointing at the stale video.
    await db.query(
      `INSERT INTO research_runs(brand_id, day, status, result, started_at, finished_at)
       VALUES ($1, '2026-12-21', 'done', $2::jsonb, $3, $3)`,
      [
        DEMO_BRAND_ID,
        JSON.stringify({
          day: "2026-12-21",
          sources: [],
          repeatsDropped: 0,
          ideas: [
            {
              videoId: stale,
              candidateId: "00000000-0000-4000-8000-000000000099",
              status: "approved",
              topic: "Already stale topic",
              reason: "test",
            },
          ],
        }),
        clock.now(),
      ],
    );
    const code = await runDay(ctx, { review: { readSource: offlineSources } });
    expect(code).toBe(0);
    expect((await getVideo(db, stale))?.holdReason).toBe("stale_topic");
  });
});
