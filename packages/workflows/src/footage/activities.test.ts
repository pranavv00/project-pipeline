import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CraftReport,
  CutList,
  EditPlan,
  ManualClock,
  RenderedVideo,
  Transcript,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getLatestArtifact,
  getVideo,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { FakeTranscriber, type Transcriber } from "@studio/media";
import type { ReelRenderer } from "@studio/render/driver";
import { DiskStore } from "@studio/storage";
import { withRetries } from "../local";
import { createRuntime, type Runtime } from "../runtime";
import { createFootageActivities, fileSha256 } from "./activities";
import { approvedClip, DEMO_WORDS, makeClip, patternRenderer, placedTranscriber } from "./fixture";
import { editFootage } from "./orchestration";

let dir: string;
const clock = new ManualClock("2026-12-21T00:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "footage-acts-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function withFreshRt(name: string, fn: (rt: Runtime) => Promise<void>) {
  const rt = await createRuntime(
    {},
    { db: await createTestDb(), clock, store: new DiskStore(join(dir, `store-${name}`)) },
  );
  try {
    await fn(rt);
  } finally {
    await rt.db.close();
  }
}

describe("footage activities", () => {
  it("start reads an approved video with no history", () =>
    withFreshRt("start-ok", async (rt) => {
      const opts = { actor: "test", at: clock.now() };
      const { videoId } = await createVideo(
        rt.db,
        { brandId: DEMO_BRAND_ID, topic: "Clip", sensitive: false },
        opts,
      );
      await applyVideoEvent(rt.db, videoId, { type: "topic_approved" }, opts);
      const acts = createFootageActivities(rt);
      expect(await acts.start({ videoId })).toEqual({
        state: "approved",
        feedback: null,
        blocked: null,
        released: false,
      });
    }));

  it("start refuses a video outside approved, scripted and planned", () =>
    withFreshRt("start-bad", async (rt) => {
      const { videoId } = await createVideo(
        rt.db,
        { brandId: DEMO_BRAND_ID, topic: "Idea", sensitive: false },
        { actor: "test", at: clock.now() },
      );
      const acts = createFootageActivities(rt);
      await expect(acts.start({ videoId })).rejects.toThrow(/Cannot edit a video in candidate/);
    }));

  it(
    "prepare cuts the silences, transcribes and moves the video to scripted",
    () =>
      withFreshRt("prep-demo", async (rt) => {
        const clipPath = join(dir, "demo.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath);
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "demo-tr.json")),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect((await getVideo(rt.db, videoId))?.state).toBe("scripted");
        const cutRow = await getLatestArtifact(rt.db, videoId, "cut_list");
        expect(cutRow).toBeDefined();
        const cut = CutList.parse(cutRow!.content);
        expect(cut.removed.some((r) => r.why === "silence")).toBe(true);
        expect(cut.verified).not.toBeNull();
        const framingRow = await getLatestArtifact(rt.db, videoId, "framing", "9:16");
        expect(framingRow).toBeDefined();
        const transcriptRow = await getLatestArtifact(rt.db, videoId, "transcript");
        expect(transcriptRow).toBeDefined();
        expect(Transcript.parse(transcriptRow!.content).words).toHaveLength(20);
      }),
    240_000,
  );

  it(
    "prepare again writes nothing new",
    () =>
      withFreshRt("prep-idem", async (rt) => {
        const clipPath = join(dir, "idempotent.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath);
        let calls = 0;
        const inner = placedTranscriber(DEMO_WORDS, join(dir, "idem-tr.json"));
        const transcriber: Transcriber = {
          transcribe(req) {
            calls += 1;
            return inner.transcribe(req);
          },
        };
        const acts = createFootageActivities(rt, { transcriber });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(calls).toBe(1);
        const before = await rt.db.query<{ a: string; e: string }>(
          `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
          [videoId],
        );
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(calls).toBe(1);
        const after = await rt.db.query<{ a: string; e: string }>(
          `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
          [videoId],
        );
        expect(after.rows[0]).toEqual(before.rows[0]);
      }),
    240_000,
  );

  it(
    "prepare holds a transcript under the coverage threshold and says to try English",
    () =>
      withFreshRt("prep-thin", async (rt) => {
        const clipPath = join(dir, "thin.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath);
        const fixtureFile = join(dir, "thin-tr.json");
        const transcriber: Transcriber = {
          async transcribe(req) {
            const first = req.cutList.kept[0]!;
            const digest = await fileSha256(req.cutFile);
            await writeFile(
              fixtureFile,
              JSON.stringify({
                [digest]: [
                  {
                    cutStartMs: first.cutStartMs,
                    cutEndMs: first.cutStartMs + 300,
                    heard: "hello",
                    confidence: 0.9,
                  },
                  {
                    cutStartMs: first.cutStartMs + 300,
                    cutEndMs: first.cutStartMs + 600,
                    heard: "world",
                    confidence: 0.9,
                  },
                ],
              }),
            );
            return new FakeTranscriber(fixtureFile).transcribe(req);
          },
        };
        const acts = createFootageActivities(rt, { transcriber });
        const result = await acts.prepare({ videoId, checkSensitive: true });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason).toBe("stage_failed");
          expect(result.detail).toMatch(/--language en/);
        }
      }),
    240_000,
  );

  it(
    "prepare holds sensitive words, and not after a release",
    () =>
      withFreshRt("prep-sens", async (rt) => {
        const clipPath = join(dir, "sensitive.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath);
        const words =
          "Ye scheme aapko guaranteed returns degi bina kisi risk ke aaj hi invest karo.";
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(words, join(dir, "sens-tr.json")),
        });
        const first = await acts.prepare({ videoId, checkSensitive: true });
        expect(first.ok).toBe(false);
        if (!first.ok) expect(first.reason).toBe("sensitive_topic");
        const second = await acts.prepare({ videoId, checkSensitive: false });
        expect(second).toEqual({ ok: true });
      }),
    240_000,
  );

  it(
    "plan stores a checked plan and subtitles and moves the video to planned",
    () =>
      withFreshRt("plan-ok", async (rt) => {
        const clipPath = join(dir, "plan-ok.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "plan-ok-tr.json")),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(await acts.plan({ videoId, revision: 0, feedback: null })).toEqual({ ok: true });
        expect((await getVideo(rt.db, videoId))?.state).toBe("planned");
        const planRow = await getLatestArtifact(rt.db, videoId, "edit_plan");
        const plan = EditPlan.parse(planRow!.content);
        expect(plan.look.id).toBe("editorial");
        expect(plan.look.how).toBe("operator");
        const subRow = await getLatestArtifact(rt.db, videoId, "subtitles");
        expect((subRow!.content as { srt: string }).srt.startsWith("1\n")).toBe(true);
        const checkRow = await getLatestArtifact(rt.db, videoId, "craft_check", "plan");
        expect(CraftReport.parse(checkRow!.content).passed).toBe(true);
      }),
    240_000,
  );

  it(
    "plan holds a failing plan check before rendering, with every failing finding",
    () =>
      withFreshRt("plan-fail", async (rt) => {
        const clipPath = join(dir, "plan-fail.mp4");
        await makeClip(clipPath, 21);
        const videoId = await approvedClip(rt, clipPath, { look: "minimal" });
        const acts = createFootageActivities(rt, {
          // The ordinary minimal demo now passes. One unsplittable word exceeds its 26-character limit.
          transcriber: placedTranscriber(
            DEMO_WORDS.replace("sawaal", "antidisestablishmentarianism"),
            join(dir, "plan-fail-tr.json"),
          ),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        const result = await acts.plan({ videoId, revision: 0, feedback: null });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason).toBe("stage_failed");
          expect(result.detail.startsWith("The plan broke ")).toBe(true);
          expect(result.detail).toContain("caption_group_chars");
          const checkRow = await getLatestArtifact(rt.db, videoId, "craft_check", "plan");
          const report = CraftReport.parse(checkRow!.content);
          expect(report.passed).toBe(false);
          for (const f of report.findings.filter((x) => x.severity === "fail")) {
            expect(result.detail).toContain(f.rule);
          }
        }
        expect((await getVideo(rt.db, videoId))?.state).toBe("scripted");
      }),
    240_000,
  );

  it(
    "plan with a length narrows the cut and cuts a file for it",
    () =>
      withFreshRt("plan-len", async (rt) => {
        const clipPath = join(dir, "plan-len.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial", lengthMs: 5000 });
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "plan-len-tr.json")),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        const result = await acts.plan({ videoId, revision: 0, feedback: null });
        if (result.ok) {
          const winRow = await getLatestArtifact(rt.db, videoId, "cut_list", "window");
          expect(winRow).toBeDefined();
          const winCut = CutList.parse(winRow!.content);
          expect(winCut.cutDurationMs).toBeLessThanOrEqual(5000);
          expect(winCut.verified).not.toBeNull();
        } else {
          expect(result.reason).toBe("stage_failed");
          expect(result.detail).toMatch(/--length/);
        }
      }),
    240_000,
  );

  it(
    "render mixes, checks and stores a reel with one scene per beat",
    () =>
      withFreshRt("render-ok", async (rt) => {
        const clipPath = join(dir, "render-ok.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "render-ok-tr.json")),
          reelRenderer: patternRenderer,
          cacheDir: join(dir, "chunks-ok"),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(await acts.plan({ videoId, revision: 0, feedback: null })).toEqual({ ok: true });
        const res = await acts.render({ videoId, revision: 0, feedback: null });
        if (!res.ok) {
          const checkRow = await getLatestArtifact(rt.db, videoId, "craft_check", "render:9:16");
          throw new Error(
            `render failed: ${res.detail}; report=${JSON.stringify(checkRow?.content)}`,
          );
        }
        expect(res.ok).toBe(true);
        const plan = EditPlan.parse(
          (await getLatestArtifact(rt.db, videoId, "edit_plan"))!.content,
        );
        const renderRow = await getLatestArtifact(rt.db, videoId, "render", "9:16");
        const rendered = RenderedVideo.parse(renderRow!.content);
        expect(rendered.scenes).toHaveLength(plan.beats.length);
        rendered.scenes.forEach((s, i) => {
          expect(s.sceneId).toBe(plan.beats[i]!.id);
        });
        const mixRow = await getLatestArtifact(rt.db, videoId, "sound_mix", "9:16");
        const mix = mixRow!.content as { lufs: number };
        expect(Math.abs(mix.lufs - -14)).toBeLessThanOrEqual(1);
        const checkRow = await getLatestArtifact(rt.db, videoId, "craft_check", "render:9:16");
        expect(CraftReport.parse(checkRow!.content).passed).toBe(true);
      }),
    300_000,
  );

  it(
    "render again renders nothing",
    () =>
      withFreshRt("render-idem", async (rt) => {
        const clipPath = join(dir, "render-idem.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
        let beats = 0;
        const countingRenderer = (): ReelRenderer => {
          const inner = patternRenderer();
          return {
            run: (job) => {
              if (job.kind === "beat") beats += 1;
              return inner.run(job);
            },
            kill: () => inner.kill(),
          };
        };
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "render-idem-tr.json")),
          reelRenderer: countingRenderer,
          cacheDir: join(dir, "chunks-idem"),
        });
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(await acts.plan({ videoId, revision: 0, feedback: null })).toEqual({ ok: true });
        expect((await acts.render({ videoId, revision: 0, feedback: null })).ok).toBe(true);
        const firstBeats = beats;
        expect(firstBeats).toBeGreaterThan(0);
        const before = await rt.db.query<{ a: string }>(
          "SELECT count(*) AS a FROM artifacts WHERE video_id=$1",
          [videoId],
        );
        expect((await acts.render({ videoId, revision: 0, feedback: null })).ok).toBe(true);
        expect(beats).toBe(firstBeats);
        const after = await rt.db.query<{ a: string }>(
          "SELECT count(*) AS a FROM artifacts WHERE video_id=$1",
          [videoId],
        );
        expect(after.rows[0]).toEqual(before.rows[0]);
      }),
    300_000,
  );

  it(
    "the whole orchestration takes an approved clip to rendered with real activities",
    () =>
      withFreshRt("e2e-acts", async (rt) => {
        const clipPath = join(dir, "e2e-acts.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "e2e-acts-tr.json")),
          reelRenderer: patternRenderer,
          cacheDir: join(dir, "chunks-e2e-acts"),
        });
        const result = await editFootage(withRetries(acts, { attempts: 2, backoffMs: 0 }), {
          videoId,
        });
        expect(result.state).toBe("rendered");
        const { rows } = await rt.db.query<{ type: string }>(
          "SELECT event->>'type' AS type FROM video_events WHERE video_id=$1 ORDER BY id",
          [videoId],
        );
        expect(rows.map((r) => r.type).slice(2)).toEqual([
          "script_written",
          "scenes_planned",
          "render_completed",
        ]);
        expect(await getLatestArtifact(rt.db, videoId, "frame_check", "9:16")).toBeDefined();
      }),
    300_000,
  );

  it(
    "a rerun after rendering writes nothing and applies nothing",
    () =>
      withFreshRt("rerun-rendered", async (rt) => {
        const clipPath = join(dir, "rerun-rendered.mp4");
        await makeClip(clipPath);
        const videoId = await approvedClip(rt, clipPath, { look: "editorial" });
        const acts = createFootageActivities(rt, {
          transcriber: placedTranscriber(DEMO_WORDS, join(dir, "rerun-rendered-tr.json")),
          reelRenderer: patternRenderer,
          cacheDir: join(dir, "chunks-rerun-rendered"),
        });
        const result = await editFootage(withRetries(acts, { attempts: 2, backoffMs: 0 }), {
          videoId,
        });
        expect(result.state).toBe("rendered");
        const before = await rt.db.query<{ a: string; e: string }>(
          `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
          [videoId],
        );
        expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
        expect(await acts.plan({ videoId, revision: 0, feedback: null })).toEqual({ ok: true });
        expect((await acts.render({ videoId, revision: 0, feedback: null })).ok).toBe(true);
        expect((await acts.check({ videoId, revision: 0, feedback: null })).ok).toBe(true);
        const after = await rt.db.query<{ a: string; e: string }>(
          `SELECT (SELECT count(*) FROM artifacts WHERE video_id=$1) AS a,
                (SELECT count(*) FROM video_events WHERE video_id=$1) AS e`,
          [videoId],
        );
        expect(after.rows[0]).toEqual(before.rows[0]);
      }),
    300_000,
  );
});
