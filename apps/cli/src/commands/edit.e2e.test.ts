import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ManualClock, VideoPackage, type ReviewCheck, type VideoId } from "@studio/core";
import { applyVideoEvent, getLatestArtifact, getVideo, listReviews } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { createRuntime, type Runtime } from "@studio/workflows";
import { demoOptions } from "@studio/workflows/review-demo";
import {
  DEMO_WORDS,
  makeClip,
  patternRenderer,
  placedTranscriber,
  scriptedReviewer,
} from "@studio/workflows/footage-testing";
import { edit } from "./edit";
import { inboxCommand } from "./inbox";

let dir: string;
const clock = new ManualClock("2026-12-21T08:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "edit-e2e-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function freshRuntime(sub: string, reviewer: (ReviewCheck | undefined)[]) {
  const db = await createTestDb();
  await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE slug='demo'");
  const agents = scriptedReviewer(db, clock, reviewer);
  const rt = await createRuntime({}, { db, clock, agents, store: new DiskStore(join(dir, sub)) });
  return rt;
}

function capture(rt: Runtime, values: Record<string, string | boolean | undefined>) {
  const lines: string[] = [];
  const errors: string[] = [];
  const ctx = {
    args: [],
    rt,
    values,
    out: (text: string) => lines.push(text),
    fail: (message: string) => {
      errors.push(message);
      return 1;
    },
  };
  return { ctx, lines, errors };
}

describe("edit end-to-end", () => {
  it("edit takes a filmed clip through packaging and an independent review to reviewed", async () => {
    const rt = await freshRuntime("pass", [undefined]);
    try {
      const clipPath = join(dir, "pass.mp4");
      await makeClip(clipPath);
      const run = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      const status = await edit(run.ctx, {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "pass-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-pass"),
        review: demoOptions,
      });
      expect(status, run.errors.join("\n")).toBe(0);
      const videoId = run.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      expect((await getVideo(rt.db, videoId))?.state).toBe("reviewed");

      const { rows: events } = await rt.db.query<{ type: string }>(
        "SELECT event->>'type' AS type FROM video_events WHERE video_id=$1 ORDER BY id",
        [videoId],
      );
      const types = events.map((e) => e.type);
      for (const expected of [
        "topic_approved",
        "script_written",
        "scenes_planned",
        "render_completed",
        "package_built",
        "review_recorded",
        "review_passed",
      ]) {
        expect(types).toContain(expected);
      }
      const indices = [
        "topic_approved",
        "script_written",
        "scenes_planned",
        "render_completed",
        "package_built",
        "review_recorded",
        "review_passed",
      ].map((name) => types.indexOf(name));
      expect(indices).toEqual([...indices].sort((a, b) => a - b));

      expect(await listReviews(rt.db, videoId)).toHaveLength(1);
      const pkgRow = await getLatestArtifact(rt.db, videoId, "package");
      const pkg = VideoPackage.parse(pkgRow!.content);
      expect(pkg.description).not.toContain("http");
      const output = run.lines.join("\n");
      expect(output).toContain("Kept ");
      expect(output).toContain("Look editorial");
      expect(output).toContain("Hook: ");
      expect(output).toContain("Plan check: passed");

      // Test 6: running edit again on a reviewed video writes nothing.
      const before = await rt.db.query<{ a: string | number; e: string | number }>(
        `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                  (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
        [videoId],
      );
      const rerun = capture(rt, { video: videoId });
      expect(
        await edit(rerun.ctx, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "pass-tr.json")),
          reelRenderer: patternRenderer,
          cacheDir: join(dir, "chunks-pass"),
          review: demoOptions,
        }),
      ).toBe(0);
      const after = await rt.db.query<{ a: string | number; e: string | number }>(
        `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                  (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
        [videoId],
      );
      expect(after.rows[0]).toEqual(before.rows[0]);
    } finally {
      await rt.db.close();
    }
  }, 600_000);

  it("a filmed video cannot reach reviewed without a review", async () => {
    const rt = await freshRuntime("no-review", []);
    try {
      const clipPath = join(dir, "no-review.mp4");
      await makeClip(clipPath);
      const run = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      const status = await edit(run.ctx, {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "no-review-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-no-review"),
        review: demoOptions,
      });
      expect(status).toBe(1);
      const videoId = run.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      const video = await getVideo(rt.db, videoId);
      expect(video?.state).toBe("needs_human");
      expect(video?.heldFrom).toBe("packaged");
      expect(video?.holdReason).toBe("reviewer_unavailable");
      await expect(
        applyVideoEvent(
          rt.db,
          videoId,
          { type: "human_released", to: "reviewed" },
          { actor: "operator", at: clock.now() },
        ),
      ).rejects.toThrow(/no review is on file/);
    } finally {
      await rt.db.close();
    }
  }, 600_000);

  it("a writer send-back holds the video for the operator, and a correction sends it through review again", async () => {
    const rt = await freshRuntime("writer-sb", ["facts", undefined]);
    try {
      const clipPath = join(dir, "writer-sb.mp4");
      await makeClip(clipPath);
      const opts = {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "writer-sb-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-writer-sb"),
        review: demoOptions,
      };
      const first = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      expect(await edit(first.ctx, opts)).toBe(1);
      const videoId = first.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      const held = await getVideo(rt.db, videoId);
      expect(held?.state).toBe("needs_human");
      expect(held?.holdReason).toBe("operator_correction");
      expect(held?.stateDetail).toContain("Repair facts");
      expect(held?.stateDetail).toContain("--correct");

      const inboxRun = capture(rt, {});
      await inboxCommand.run(inboxRun.ctx);
      const inboxText = inboxRun.lines.join("\n");
      expect(inboxText).toContain("operator_correction");
      expect(inboxText).toContain("--correct");

      const wordsRun = capture(rt, { video: videoId, words: true });
      expect(await edit(wordsRun.ctx, opts)).toBe(0);
      const lines = wordsRun.lines.map((line) => line.split("\t")[1]!);
      lines[0] = "Kyaa";
      const fixFile = join(dir, "writer-sb-fix.txt");
      await writeFile(fixFile, lines.join("\n") + "\n");

      const second = capture(rt, { video: videoId, correct: fixFile });
      expect(await edit(second.ctx, opts), second.errors.join("\n")).toBe(0);
      expect((await getVideo(rt.db, videoId))?.state).toBe("reviewed");
      expect(await listReviews(rt.db, videoId)).toHaveLength(2);
    } finally {
      await rt.db.close();
    }
  }, 600_000);

  it("a scene-planner send-back rebuilds the plan with the reviewer's reason", async () => {
    const rt = await freshRuntime("planner-sb", ["sameness", undefined]);
    try {
      const clipPath = join(dir, "planner-sb.mp4");
      await makeClip(clipPath);
      const run = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      const status = await edit(run.ctx, {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "planner-sb-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-planner-sb"),
        review: demoOptions,
      });
      expect(status, run.errors.join("\n")).toBe(0);
      const videoId = run.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      expect((await getVideo(rt.db, videoId))?.state).toBe("reviewed");
      const { rows: plans } = await rt.db.query<{
        meta: { revision: number; feedback: string | null };
      }>("SELECT meta FROM artifacts WHERE video_id=$1 AND kind='edit_plan' ORDER BY version", [
        videoId,
      ]);
      expect(plans).toHaveLength(2);
      expect(plans[1]?.meta.revision).toBe(1);
      expect(plans[1]?.meta.feedback).toContain("Repair sameness");
    } finally {
      await rt.db.close();
    }
  }, 600_000);

  it("a brand-fit send-back holds the video and says to bring another clip", async () => {
    const rt = await freshRuntime("brand-sb", ["brand_fit"]);
    try {
      const clipPath = join(dir, "brand-sb.mp4");
      await makeClip(clipPath);
      const run = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      expect(
        await edit(run.ctx, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "brand-sb-tr.json")),
          reelRenderer: patternRenderer,
          cacheDir: join(dir, "chunks-brand-sb"),
          review: demoOptions,
        }),
      ).toBe(1);
      const videoId = run.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      const held = await getVideo(rt.db, videoId);
      expect(held?.state).toBe("needs_human");
      expect(held?.holdReason).toBe("operator_correction");
      expect(held?.stateDetail).toContain("--clip <file> --own");
    } finally {
      await rt.db.close();
    }
  }, 600_000);

  it("running edit again on a reviewed video writes nothing", async () => {
    const rt = await freshRuntime("rerun-reviewed", [undefined]);
    try {
      const clipPath = join(dir, "rerun-reviewed.mp4");
      await makeClip(clipPath);
      const opts = {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "rerun-reviewed-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-rerun-reviewed"),
        review: demoOptions,
      };
      const first = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
      expect(await edit(first.ctx, opts), first.errors.join("\n")).toBe(0);
      const videoId = first.lines[0]!.replace(/^Video\s+/, "").trim() as VideoId;
      const before = await rt.db.query<{ a: string | number; e: string | number }>(
        `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                  (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
        [videoId],
      );
      const second = capture(rt, { video: videoId });
      expect(await edit(second.ctx, opts)).toBe(0);
      const after = await rt.db.query<{ a: string | number; e: string | number }>(
        `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                  (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
        [videoId],
      );
      expect(after.rows[0]).toEqual(before.rows[0]);
    } finally {
      await rt.db.close();
    }
  }, 600_000);
});
