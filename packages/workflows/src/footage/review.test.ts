import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ReviewerInput,
  createOfflineRunner,
  offlinePackage,
  reviewVideo,
  type AgentRequest,
  type AgentRunner,
} from "@studio/agents";
import recording from "@studio/agents/fixtures/reviewer.json";
import { ManualClock, PackageDraft, ReviewAnswer, VideoId } from "@studio/core";
import { applyVideoEvent, createVideo, DEMO_BRAND_ID, getVideo, setVideoOrigin } from "@studio/db";
import { createTestDb, recordTestReview } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { unspokenNumber } from "../review/checks";
import { demoOptions, demoRender } from "../review/demo";
import { footageProduction, lastOrders } from "../review/inputs";
import { runReview } from "../review/activities";
import { createRuntime } from "../runtime";
import { createFootageActivities } from "./activities";
import {
  approvedClip,
  makeClip,
  patternRenderer,
  placedTranscriber,
  scriptedReviewer,
} from "./fixture";

const validPackage = {
  title: "40 lakh rupaye",
  description: "Paisa bacha hai",
  caption: "Paisa bacha hai #paisa",
  tags: ["paisa"],
  hashtags: ["#paisa"],
  thumbnails: [
    { text: "40 lakh A", path: "c0.png" },
    { text: "40 lakh B", path: "c1.png" },
    { text: "40 lakh C", path: "c2.png" },
  ],
};

const sampleVideoId = VideoId.parse("00000000-0000-4000-8000-000000000007");

describe("footage packaging and review", () => {
  it("offlinePackage packages a transcript with only spoken numbers and no sources", () => {
    const draft = offlinePackage({
      language: "hinglish",
      workingTitle: "Paisa",
      styleSlug: "footage-editorial",
      lines: [
        { text: "Kya aap jaante hain kitna paisa bacha hai?" },
        { text: "40 lakh rupaye." },
        { text: "Yahi sach hai." },
      ],
      sources: [],
    });
    const parsed = PackageDraft.parse(draft);
    const allCopy = [
      ...parsed.titles.map((t) => t.title),
      parsed.summary,
      ...parsed.thumbnails,
    ].join(" ");
    const nums = allCopy.match(/\d+(?:[.,]\d+)*%?/g) ?? [];
    for (const n of nums) expect(n).toBe("40");
  });

  it("lastOrders skips a published video that has no scene plan and generated review still works", async () => {
    const dir = await mkdtemp(join(tmpdir(), "footage-rev-"));
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-21T00:00:00Z");
      const opts = { actor: "test", at: clock.now() };
      const filmed = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Published clip", sensitive: false },
        opts,
      );
      await setVideoOrigin(db, filmed.videoId, "footage");
      await applyVideoEvent(db, filmed.videoId, { type: "topic_approved" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "script_written" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "scenes_planned" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "render_completed" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "package_built" }, opts);
      await recordTestReview(db, filmed.videoId);
      await applyVideoEvent(db, filmed.videoId, { type: "review_passed" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "slot_assigned" }, opts);
      await applyVideoEvent(db, filmed.videoId, { type: "publish_confirmed" }, opts);

      const gen = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Kestrel", sensitive: false },
        opts,
      );
      await applyVideoEvent(db, gen.videoId, { type: "topic_approved" }, opts);
      const orders = await lastOrders(db, DEMO_BRAND_ID, gen.videoId);
      expect(orders).toEqual([]);

      await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
      const baseRt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
      await demoRender(baseRt, gen.videoId, 50);
      const agents = createOfflineRunner({
        db,
        clock,
        script: { reviewer: [{ output: ReviewAnswer.parse(recording) }] },
      });
      const result = await runReview({ ...baseRt, agents }, gen.videoId, {
        ...demoOptions,
        inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
      });
      expect(result.state).toBe("reviewed");
      expect((await getVideo(db, gen.videoId))?.state).toBe("reviewed");
    } finally {
      await db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("holds a filmed video whose sensitive words only read as such on screen", async () => {
    const dir = await mkdtemp(join(tmpdir(), "footage-sensitive-"));
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-21T00:00:00Z");
      await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
      const rt = await createRuntime(
        {},
        { db, clock, store: new DiskStore(dir), agents: scriptedReviewer(db, clock, [undefined]) },
      );
      const file = join(dir, "clip.mp4");
      await makeClip(file, 16);
      const videoId = await approvedClip(rt, file, { look: "marker" });
      // The pause in "lose: weight" hides the phrase in speech. The card draws it without the colon.
      const said =
        "Kya aap jaante hain ki sabse bada sawaal kya hai? Yeh baat maine khud dekhi hai doston. Pehle lose: weight karna tha, ab roz subah chalna hai. Yahi sach hai, aur yahi sabse badi baat hai. Aap bhi try karo.";
      const acts = createFootageActivities(rt, {
        transcriber: placedTranscriber(said, join(dir, "words.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks"),
      });
      expect(await acts.prepare({ videoId, checkSensitive: true })).toEqual({ ok: true });
      expect(await acts.plan({ videoId, revision: 0, feedback: null })).toEqual({ ok: true });
      expect((await acts.render({ videoId, revision: 0, feedback: null })).ok).toBe(true);
      await applyVideoEvent(
        db,
        videoId,
        { type: "render_completed" },
        { actor: "test", at: clock.now() },
      );
      expect((await footageProduction(db, videoId))?.onScreen.join("\n")).toContain("lose weight");
      expect(await runReview(rt, videoId, demoOptions)).toMatchObject({
        state: "needs_human",
        hold: "sensitive_topic",
      });
    } finally {
      await db.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 180_000);

  it("a generated reviewer input with no sources is still refused", () => {
    expect(
      ReviewerInput.safeParse({
        video: { frames: ["a.png"], captions: ["x"] },
        package: validPackage,
        sources: [],
      }).success,
    ).toBe(false);
  });

  it("a footage reviewer input needs the transcript and refuses sources", () => {
    expect(
      ReviewerInput.safeParse({
        origin: "footage",
        video: { frames: ["a.png"], captions: ["x"] },
        package: validPackage,
      }).success,
    ).toBe(false);
    expect(
      ReviewerInput.safeParse({
        origin: "footage",
        video: { frames: ["a.png"], captions: ["x"] },
        package: validPackage,
        transcript: { text: "40 lakh rupaye", declaration: "declared as theirs" },
        sources: [{ url: "https://example.com", title: "X", page: "Y" }],
      }).success,
    ).toBe(false);
    expect(
      ReviewerInput.safeParse({
        origin: "footage",
        video: { frames: ["a.png"], captions: ["x"] },
        package: validPackage,
        transcript: { text: "40 lakh rupaye", declaration: "declared as theirs" },
      }).success,
    ).toBe(true);
  });

  it("a footage review sends the transcript and the declaration and no file path", async () => {
    let captured: AgentRequest<unknown> | undefined;
    const runner: AgentRunner = {
      mode: "fixture",
      run(req) {
        captured = req as AgentRequest<unknown>;
        return Promise.resolve({
          output: ReviewAnswer.parse(recording) as never,
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
          durationMs: 1,
          attempts: 1,
        });
      },
    };
    await reviewVideo(runner, sampleVideoId, {
      origin: "footage",
      video: { frames: ["/tmp/beat-B1.png"], captions: ["40 lakh rupaye"], onScreen: ["40 LAKH"] },
      package: {
        ...validPackage,
        thumbnails: validPackage.thumbnails.map((t, i) => ({
          ...t,
          path: `/Users/apple/cover-${i}.png`,
        })),
      },
      transcript: {
        text: "Kya aap jaante hain? 40 lakh rupaye.",
        declaration:
          "These are the operator's own words, in a clip they filmed and declared as theirs on 2026-12-21T00:00:00Z (file clip.mp4).",
      },
    });
    expect(captured).toBeDefined();
    expect(captured!.prompt).toContain("Kya aap jaante hain? 40 lakh rupaye.");
    expect(captured!.prompt).toContain("declared as theirs");
    expect(captured!.system).toContain("the operator's own filmed clip");
    expect(captured!.prompt).not.toMatch(/\/(Users|tmp|private|var)\//);
  });

  it("unspokenNumber finds a number nobody said", () => {
    expect(unspokenNumber("40 lakh rupaye", ["40 LAKH", "50%"])).toBe("50%");
    expect(unspokenNumber("40 lakh rupaye", ["40 LAKH"])).toBeNull();
  });
});
