import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { AgentUnavailableError, createOfflineRunner } from "@studio/agents";
import {
  ManualClock,
  ReviewAnswer,
  VideoPackage,
  type AutonomyMode,
  type ReviewCheck,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getLatestArtifact,
  getVideo,
  getVideoPosition,
  listArtifacts,
  listReviews,
  saveArtifact,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { ffmpeg } from "@studio/media/ffmpeg";
import { approved } from "@studio/publisher/contracts";
import recording from "@studio/agents/fixtures/reviewer.json";
import { createRuntime, type Runtime } from "../runtime";
import { createReviewActivities, runReview, type ReviewOptions } from "./activities";
import { demoRender, demoOptions } from "./demo";
import { checkEvidence, offlineSources } from "./checks";
import { production } from "./inputs";

let rt: Runtime;
let dir: string;
const clock = new ManualClock("2026-12-21T00:00:00Z");
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "review-test-"));
  rt = await createRuntime({}, { db: await createTestDb(), clock, store: new DiskStore(dir) });
});
afterAll(async () => {
  await rt.db.close();
  await rm(dir, { recursive: true, force: true });
});

const fixture: ReviewOptions = {
  ...demoOptions,
  inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
};
async function rendered(mode: AutonomyMode = "automatic", sensitive = false, value: 50 | 90 = 50) {
  const { db } = rt;
  await db.query("UPDATE brands SET autonomy_mode=$1 WHERE id=$2", [mode, DEMO_BRAND_ID]);
  const options = { actor: "test", at: clock.now() };
  const { videoId } = await createVideo(
    db,
    { brandId: DEMO_BRAND_ID, topic: "Kestrel", sensitive },
    options,
  );
  await applyVideoEvent(db, videoId, { type: "topic_approved" }, options);
  await demoRender(rt, videoId, value);
  return videoId;
}
function reviewer(low?: ReviewCheck, confident = true, thumbnail = 1) {
  const output = ReviewAnswer.parse({ ...recording, confident, thumbnail });
  if (low) output.scores[low] = { score: 2, reason: "Repair " + low };
  return {
    ...rt,
    agents: createOfflineRunner({ db: rt.db, clock, script: { reviewer: [{ output }] } }),
  };
}
it.each([
  ["facts", "writer", "approved"],
  ["originality", "writer", "approved"],
  ["policy", "packager", "rendered"],
  ["brand_fit", "editor_in_chief", "candidate"],
  ["quality", "producer", "planned"],
  ["sameness", "scene_planner", "scripted"],
] as const)("routes %s and records the reason", async (check, to, state) => {
  const id = await rendered();
  expect(await runReview(reviewer(check), id, fixture)).toMatchObject({ state, to });
  expect(await getVideo(rt.db, id)).toMatchObject({ state, flagged: true, reworkCount: 1 });
  expect(await listReviews(rt.db, id)).toMatchObject([
    { sendBackTo: to, minScore: 2, verdict: "send_back" },
  ]);
});
it("tells the packager why its last package was sent back, and only for the same renders", async () => {
  const id = await rendered();
  const prompts: string[] = [];
  const review = (low?: ReviewCheck) => {
    const { agents, ...rest } = reviewer(low);
    const spy: Runtime["agents"] = {
      mode: agents.mode,
      run: (request) => {
        if (request.role === "packager") prompts.push(request.prompt);
        return agents.run(request);
      },
    };
    return runReview({ ...rest, agents: spy }, id, fixture);
  };
  await review("policy");
  await review("facts");
  expect(await getVideo(rt.db, id)).toMatchObject({ state: "approved" });
  await demoRender(rt, id, 50);
  await review();
  const [first, second, third] = prompts;
  expect(first).not.toContain("Repair policy");
  expect(second).toContain("Repair policy");
  expect(second!.replace(/<data [\s\S]*?<\/data>/g, "")).not.toContain("Repair policy");
  expect(third).toBe(first);
});
it("stops after exactly three reworks", async () => {
  const id = await rendered();
  for (let i = 1; i <= 3; i++)
    expect(await runReview(reviewer("policy"), id, fixture)).toMatchObject({
      state: "rendered",
      attempt: i,
    });
  expect(await runReview(reviewer("policy"), id, fixture)).toMatchObject({
    state: "needs_human",
    hold: "review_exhausted",
    attempt: 4,
  });
  expect(await listReviews(rt.db, id)).toHaveLength(4);
  expect(await getVideoPosition(rt.db, id)).toMatchObject({ reworkCount: 3, reviewOnFile: true });
});
it.each([
  ["approve_all", false, "awaiting_approval"],
  ["approve_flagged", false, null],
  ["automatic", false, null],
  ["automatic", true, "sensitive_topic"],
] as const)("applies %s with sensitive=%s", async (mode, sensitive, hold) => {
  const id = await rendered(mode, sensitive);
  await runReview(reviewer(undefined, true, 2), id, fixture);
  expect(await getVideo(rt.db, id)).toMatchObject({
    state: hold ? "needs_human" : "reviewed",
    holdReason: hold,
  });
  const pkg = await getLatestArtifact(rt.db, id, "package");
  const content = VideoPackage.parse(pkg?.content);
  expect(content.thumbnailKey).toBe(content.thumbnailKeys[1]);
  expect(content.description).toContain("https://kestrel.example/release");
  expect(content.renders.instagram!.version).toBe(1);
  expect(await listReviews(rt.db, id)).toMatchObject([
    { packageArtifactId: pkg!.id, verdict: "pass" },
  ]);
});
it("holds a video whose sensitive words are only on screen", async () => {
  const id = await rendered();
  const plan = (await getLatestArtifact(rt.db, id, "scene_plan"))!;
  const { scenes, ...rest } = plan.content as { scenes: { props: object }[] };
  scenes[0]!.props = { headline: "Election results tonight" };
  await saveArtifact(rt.db, {
    videoId: id,
    kind: "scene_plan",
    content: { ...rest, scenes },
    createdBy: "test",
  });
  expect(await runReview(reviewer(), id, fixture)).toMatchObject({
    state: "needs_human",
    hold: "sensitive_topic",
  });
});
it("samples real frames, blocks a bad figure, and accepts the corrected version", async () => {
  const id = await rendered("automatic", false, 90);
  const blocked = await runReview(rt, id, demoOptions);
  expect(blocked.to).toBe("writer");
  expect(blocked.detail).toContain("90%");
  await demoRender(rt, id, 50);
  expect(await runReview(rt, id, demoOptions)).toMatchObject({ state: "reviewed", attempt: 2 });
  expect(await approved(rt.db, id)).toBeDefined();
  const { rows } = await rt.db.query<{
    input: { prompt: string; images: string[]; tools: string };
  }>("SELECT input FROM agent_runs WHERE role='reviewer' AND video_id=$1", [id]);
  expect(rows).toHaveLength(2);
  for (const { input } of rows) {
    expect(input.tools).toBe("none");
    expect(input.images).toHaveLength(6);
    expect(input.prompt).not.toMatch(
      /workingTitle|claims|scene_plan|stat_callout|styleSlug|"script"|brief|notes|lineIds|beat|signature/,
    );
  }
});
it("keeps the flag on a corrected approve_flagged video", async () => {
  const id = await rendered("approve_flagged", false, 90);
  await runReview(rt, id, fixture);
  await demoRender(rt, id, 50);
  expect(await runReview(rt, id, fixture)).toMatchObject({ hold: "awaiting_approval" });
  expect(await getVideo(rt.db, id)).toMatchObject({ flagged: true, state: "needs_human" });
});
it("holds unsure scores and refuses a passing event after package replacement", async () => {
  const id = await rendered();
  expect(await runReview(reviewer(undefined, false), id, fixture)).toMatchObject({
    hold: "reviewer_unsure",
  });
  expect(await listReviews(rt.db, id)).toMatchObject([{ verdict: "needs_human" }]);
  const pass = await rendered("approve_all");
  await runReview(rt, pass, fixture);
  const opts = { actor: "operator", at: clock.now() };
  await applyVideoEvent(rt.db, pass, { type: "human_released", to: "packaged" }, opts);
  await saveArtifact(rt.db, {
    videoId: pass,
    kind: "package",
    content: { title: "Changed" },
    createdBy: "test",
  });
  await expect(applyVideoEvent(rt.db, pass, { type: "review_passed" }, opts)).rejects.toThrow(
    /no passing review/,
  );
});
it("keeps the underlying reason when packaging cannot get a valid answer", async () => {
  const id = await rendered();
  const problem = new AgentUnavailableError("packager", "no answer", {
    cause: new Error("proxy failed with Bearer abcdefghijklmnop"),
  });
  const agents = {
    ...rt.agents,
    run: () => Promise.reject(problem),
  };
  const result = await runReview({ ...rt, agents }, id, fixture);
  expect(result.detail).toMatch(
    /Unable to build a valid package\. .*no answer.*proxy failed with \[redacted\]/,
  );
  expect((await getVideo(rt.db, id))?.stateDetail).toBe(result.detail);
  expect(result.detail).not.toContain("abcdefghijklmnop");
});

it("checkpoints an outage without manufacturing an approvable review", async () => {
  const id = await rendered();
  const agents = createOfflineRunner({
    db: rt.db,
    clock,
    script: { reviewer: [{ unavailable: "offline" }] },
  });
  expect(await runReview({ ...rt, agents }, id, fixture)).toMatchObject({
    hold: "reviewer_unavailable",
    state: "needs_human",
  });
  expect(await getVideoPosition(rt.db, id)).toMatchObject({ reviewOnFile: false });
  expect(await listReviews(rt.db, id)).toHaveLength(0);
  expect(
    (
      await rt.db.query(
        "SELECT 1 FROM review_assessments r JOIN video_events e ON e.id=r.event_id WHERE e.video_id=$1",
        [id],
      )
    ).rows,
  ).toHaveLength(1);
});
it("replays without duplicate effects and detects a replaced render", async () => {
  const videoId = await rendered();
  const acts = createReviewActivities(rt, fixture);
  const eventId = (
    await rt.db.query<{ id: number }>("SELECT max(id) AS id FROM video_events WHERE video_id=$1", [
      videoId,
    ])
  ).rows[0]!.id;
  const input = { eventId, videoId };
  const pkg = await acts.buildPackage(input);
  if ("state" in pkg) throw new Error(pkg.detail);
  expect(await acts.buildPackage(input)).toEqual(pkg);
  const check = await acts.assessVideo(pkg);
  expect(await acts.assessVideo(pkg)).toEqual(check);
  const render = (await getLatestArtifact(rt.db, videoId, "render", "9:16"))!;
  await saveArtifact(rt.db, {
    videoId,
    kind: "render",
    variant: render.variant,
    content: render.content,
    createdBy: "test",
  });
  for (let i = 0; i < 2; i++)
    expect(await acts.recordAndRoute(pkg, check)).toMatchObject({
      state: "needs_human",
      hold: "stage_failed",
    });
  expect(await listReviews(rt.db, videoId)).toHaveLength(0);
  expect((await listArtifacts(rt.db, videoId)).filter((a) => a.kind === "thumbnail")).toHaveLength(
    3,
  );
});
it("only lowers scores, detects copied words and compares ten scene orders", async () => {
  const id = await rendered();
  const data = (await production(rt.db, id))!;
  const url = data.script.sources[0]!.url;
  const answer = ReviewAnswer.parse(recording);
  answer.scores.quality = { score: 1, reason: "broken" };
  const evidence = {
    ...data,
    pages: new Map([[url, (await offlineSources(url)) + " " + data.captions.join(" ")]]),
    quality: ["too loud"],
    history: [data.order],
  };
  const { scores } = checkEvidence(answer, evidence);
  expect(scores.quality.score).toBe(1);
  expect(scores.originality.score).toBe(3);
  expect(scores.sameness.score).toBe(3);
  expect(
    checkEvidence(answer, {
      ...evidence,
      history: [...Array<string[]>(10).fill(["different"]), data.order],
    }).scores.sameness.score,
  ).toBe(4);
});

it("rejects fabricated scores even for the current package", async () => {
  const videoId = await rendered();
  const acts = createReviewActivities(reviewer("facts"), fixture);
  const { rows } = await rt.db.query<{ id: number }>(
    "SELECT max(id) AS id FROM video_events WHERE video_id=$1",
    [videoId],
  );
  const pkg = await acts.buildPackage({ videoId, eventId: rows[0]!.id });
  if ("state" in pkg) throw new Error(pkg.detail);
  await acts.assessVideo(pkg);
  expect(
    await acts.recordAndRoute(pkg, {
      answer: ReviewAnswer.parse(recording),
      sensitive: false,
      reviewer: "fixture",
    }),
  ).toMatchObject({ state: "needs_human", hold: "stage_failed" });
  expect(await listReviews(rt.db, videoId)).toHaveLength(0);
});

it("never reuses a previous pass if a second opinion is unavailable", async () => {
  const id = await rendered("approve_all");
  await runReview(rt, id, fixture);
  const opts = { actor: "operator", at: clock.now() };
  await applyVideoEvent(rt.db, id, { type: "human_released", to: "packaged" }, opts);
  const agents = createOfflineRunner({
    db: rt.db,
    clock,
    script: { reviewer: [{ unavailable: "offline" }] },
  });
  expect(await runReview({ ...rt, agents }, id, fixture)).toMatchObject({
    hold: "reviewer_unavailable",
  });
  expect(await approved(rt.db, id)).toBeUndefined();
  await expect(
    applyVideoEvent(rt.db, id, { type: "human_released", to: "reviewed" }, opts),
  ).rejects.toThrow(/no review/);
});

it("records the model that reviewed a live video", async () => {
  const id = await rendered();
  const { agents, ...rest } = reviewer();
  const live: Runtime["agents"] = {
    mode: "live",
    run: async (request) => ({ ...(await agents.run(request)), model: "gemini-3-pro" }),
  };
  await runReview({ ...rest, agents: live }, id, { ...fixture, readSource: offlineSources });
  const [review] = await listReviews(rt.db, id);
  expect(review).toMatchObject({ verdict: "pass", reviewer: "gemini-3-pro" });
});

it("holds a missing source and never substitutes a fixture reviewer in live mode", async () => {
  const id = await rendered();
  expect(
    await runReview(rt, id, { ...fixture, readSource: () => Promise.resolve(undefined) }),
  ).toMatchObject({
    hold: "reviewer_unsure",
    state: "needs_human",
  });
  const live = await rendered();
  expect(
    await runReview({ ...rt, config: { ...rt.config, publishMode: "live" } }, live, fixture),
  ).toMatchObject({ hold: "reviewer_unavailable", state: "needs_human" });
});

it("checks the line against the cited claim even if the page contains both numbers", async () => {
  const data = (await production(rt.db, await rendered()))!;
  data.script.lines[1]!.text = "Kestrel cut rates by ९०%";
  data.captions = data.script.lines.map((line) => line.text);
  const answer = checkEvidence(ReviewAnswer.parse(recording), {
    ...data,
    pages: new Map([[data.script.sources[0]!.url, "Kestrel cut rates by 50%. Usage rose 90%."]]),
    quality: [],
    history: [],
  });
  expect(answer.scores.facts.score).toBe(3);
  expect(answer.scores.facts.reason).toContain("90%");
});

it("rejects a quiet, truncated, square render despite passing reviewer scores", async () => {
  const id = await rendered();
  const [render] = (await production(rt.db, id))!.media;
  const original = join(dir, "original.mp4");
  const damaged = join(dir, "damaged.mp4");
  await rt.store.getToFile(render!.storageKey, original);
  // https://ffmpeg.org/ffmpeg-filters.html#volume
  await ffmpeg(["-i", original, "-t", "2", "-vf", "crop=360:360", "-af", "volume=0.1", damaged]);
  const storageKey = id + "/damaged.mp4";
  await rt.store.putFile(storageKey, damaged);
  await saveArtifact(rt.db, {
    videoId: id,
    kind: "render",
    variant: "9:16",
    storageKey,
    content: { ...render, storageKey },
    createdBy: "test",
  });
  const result = await runReview(rt, id, demoOptions);
  expect(result).toMatchObject({ state: "planned", to: "producer" });
  expect(result.detail).toContain("loudness");
  expect(result.detail).toContain("instagram_reels: Reels duration");
  expect(result.detail).toContain("youtube_shorts: wrong aspect ratio");
});

it("holds with the store address and cause when packaging exhausts thumbnail upload retries", async () => {
  const id = await rendered();
  const runtime = await createRuntime(
    {
      S3_ENDPOINT: "http://127.0.0.1:1",
      S3_ACCESS_KEY_ID: "fixture",
      S3_SECRET_ACCESS_KEY: "fixture",
    },
    { db: rt.db, clock, agents: rt.agents },
  );
  const result = await runReview(runtime, id, fixture);
  expect(result.hold).toBe("stage_failed");
  expect(result.detail).toMatch(
    /Packaging failed after retries\. Cannot reach object store at 127\.0\.0\.1:1.*ECONNREFUSED/,
  );
  expect((await getVideo(rt.db, id))?.stateDetail).toBe(result.detail);
});

it("believes a saved passage or quote only when the page itself has it", async () => {
  const data = (await production(rt.db, await rendered()))!;
  const { url } = data.script.sources[0]!;
  const page = (await offlineSources(url))!;
  const judge = (passage: string, quote?: string, shown = page) => {
    const script = structuredClone(data.script);
    script.sources[0]!.passages = [{ id: "C1-p1", text: passage }];
    const line = script.lines.find((l) => l.claims.some((c) => c.sourceUrl === url))!;
    for (const claim of line.claims) claim.passageId = "C1-p1";
    if (quote) script.quotes = [{ text: quote, passageId: "C1-p1", who: "Kestrel" }];
    return checkEvidence(ReviewAnswer.parse(recording), {
      ...data,
      script,
      pages: new Map(data.script.sources.map((s) => [s.url, shown])),
      quality: [],
      history: [],
    }).scores.facts;
  };
  const real = "We released the weights for users to run it themselves";
  expect(judge(real).score).toBeGreaterThan(3);
  expect(judge(real, "released the weights").score).toBeGreaterThan(3);
  const marked = page.replace("the weights for", "the weights[1] [note 2] for");
  expect(judge(real, undefined, marked).score).toBeGreaterThan(3);
  expect(judge("मशीन 1964 में बनी", undefined, page + " मशीन १९६४ में बनी।").score).toBeGreaterThan(3);
  expect(judge("Kestrel gave every user free servers").reason).toContain(
    "the passage C1-p1 is not on the page",
  );
  expect(judge(real, "we gave it all away").reason).toContain("is not on the page it cites");
});

it("excuses copied wording only inside quotation marks", async () => {
  const data = (await production(rt.db, await rendered()))!;
  const { url } = data.script.sources[0]!;
  const copied = "We released the weights for users to run it themselves";
  const judge = (text: string) => {
    const script = structuredClone(data.script);
    script.sources[0]!.passages = [{ id: "C1-p1", text: copied }];
    script.quotes = [{ text: copied, passageId: "C1-p1", who: "Kestrel" }];
    script.lines[0]!.text = text;
    return checkEvidence(ReviewAnswer.parse(recording), {
      ...data,
      script,
      captions: script.lines.map((l) => l.text),
      pages: new Map([[url, copied + "."]]),
      quality: [],
      history: [],
    }).scores.originality.score;
  };
  expect(judge(`They said "${copied}"`)).toBeGreaterThan(3);
  expect(judge(copied)).toBe(3);
});
