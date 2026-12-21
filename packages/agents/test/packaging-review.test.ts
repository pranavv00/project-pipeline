import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PackageDraft,
  REVIEW_CHECKS,
  ReviewAnswer,
  routeReview,
  winningTitle,
  type Script,
} from "@studio/core";
import {
  applyVideoEvent,
  getBrandBySlug,
  listBrandStyles,
  type Brand,
  type Db,
  type Style,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AgentUnavailableError,
  createOfflineRunner,
  DEFAULT_FIXTURES_DIR,
  draftPackage,
  fixtureKeyFor,
  offlinePackage,
  offlineScript,
  reviewVideo,
  type AgentRequest,
  type AgentRunner,
  type ReviewerInput,
} from "../src/index";
import { DEMO_TOPICS } from "./demo-topics";

// https://vitest.dev/api/expect.html
let db: Db;
let brand: Brand;
let styles: Style[];
beforeAll(async () => {
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
  styles = await listBrandStyles(db, brand.id);
});
afterAll(() => db.close());

/** Every request the runner saw, so a test can check what a role offered as a fallback. */
function recordingsOnly(seen: AgentRequest<unknown>[] = []): AgentRunner {
  const runner = createOfflineRunner({ db });
  return {
    mode: runner.mode,
    run: (request) => {
      seen.push(request as AgentRequest<unknown>);
      return runner.run({ ...request, offline: undefined });
    },
  };
}

async function recordings(role: string) {
  const dir = join(DEFAULT_FIXTURES_DIR, role);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => ({
      file,
      answer: JSON.parse(await readFile(join(dir, file), "utf8")) as unknown,
    })),
  );
}

/** The script the offline writer produces for a demo topic. */
function demoScript(topic: (typeof DEMO_TOPICS)[number]): Script {
  const style = styles.find((s) => s.slug === topic.styleSlug)!;
  return offlineScript({
    brand,
    style,
    topic: topic.topic,
    angle: topic.angle,
    lessons: [],
    lead: topic.lead,
    brief: {
      hook: "Open on the question.",
      beats: style.spec.beats.map((b) => ({ name: b.name, purpose: b.purpose })),
      lengthSec: topic.lengthSec,
      titlePattern: style.spec.titlePattern,
      thumbnailPattern: "One bold line.",
      whyItWorks: "It is moving.",
      gap: "Ours tests it.",
      styleSlug: style.slug,
    },
  });
}

/** What the review stage shows the reviewer, built from the package and the script. */
function reviewerInput(script: Script, draft: PackageDraft): ReviewerInput {
  return {
    video: { frames: ["frame-1.png"], captions: script.lines.map((l) => l.text) },
    package: {
      title: winningTitle(draft),
      description: [draft.summary, ...script.sources.map((s) => `${s.title} — ${s.url}`)].join(
        "\n\n",
      ),
      caption: draft.summary,
      tags: draft.tags,
      hashtags: draft.hashtags,
      thumbnails: draft.thumbnails.map((text, i) => ({ text, path: `cover-${i}.png` })),
    },
    sources: script.sources.map((s) => ({ ...s, page: s.title })),
  };
}

describe("recorded packager and reviewer answers", () => {
  it("all parse with their schemas, and every low score has a specific reason", async () => {
    const packages = await recordings("packager");
    expect(packages.length).toBeGreaterThanOrEqual(DEMO_TOPICS.length);
    for (const { file, answer } of packages) {
      const draft = PackageDraft.safeParse(answer);
      expect(draft.success, file).toBe(true);
    }
    const reviews = await recordings("reviewer");
    expect(reviews.length).toBeGreaterThanOrEqual(DEMO_TOPICS.length);
    for (const { file, answer } of reviews) {
      const review = ReviewAnswer.safeParse(answer);
      expect(review.success, file).toBe(true);
      for (const check of REVIEW_CHECKS)
        expect(review.data!.scores[check].reason.length, `${file} ${check}`).toBeGreaterThan(10);
    }
  });

  it("exist for every demo topic, keyed the way the runner looks them up", async () => {
    const packagers = (await recordings("packager")).map((r) => r.file);
    const reviewers = (await recordings("reviewer")).map((r) => r.file);
    for (const topic of DEMO_TOPICS) {
      const script = demoScript(topic);
      expect(script.workingTitle).toBe(topic.workingTitle);
      expect(packagers).toContain(`${fixtureKeyFor(`en ${script.workingTitle}`)}.json`);
      expect(reviewers).toContain(`${fixtureKeyFor(topic.title)}.json`);
    }
  });
});

describe("the demo slate offline, from script to review verdict", () => {
  it.each(DEMO_TOPICS)("$topic", async (topic) => {
    const videoId = await createVideoAt(db, "rendered", { topic: topic.topic });
    const script = demoScript(topic);
    const runner = recordingsOnly();

    const { draft, fallback } = await draftPackage(runner, videoId, script, "Tech in 24");
    expect(fallback).toBe(false);
    expect(winningTitle(draft)).toBe(topic.title);
    expect(new Set(draft.thumbnails).size).toBe(3);
    const domain = new URL(topic.lead.url).hostname.replace(/^www\./, "").split(".")[0]!;
    expect(draft.summary.toLowerCase()).toContain(domain);
    expect(draft.hashtags).toContain("#TechIn24");

    const answer = await reviewVideo(runner, videoId, reviewerInput(script, draft));
    // The offline writer's rehearsal says nothing about the topic, so an honest
    // reviewer must not pass it.
    const route = routeReview(answer.scores, answer);
    expect(route).toMatchObject({ verdict: "send_back", to: "editor_in_chief" });
    expect(answer.confident).toBe(true);
    for (const check of REVIEW_CHECKS) expect(answer.scores[check].score).toBeGreaterThanOrEqual(1);

    const { rows } = await db.query<{ role: string; model: string; status: string }>(
      "SELECT role, model, status FROM agent_runs WHERE video_id=$1 ORDER BY role",
      [videoId],
    );
    expect(rows).toEqual([
      { role: "packager", model: "recording", status: "ok" },
      { role: "reviewer", model: "recording", status: "ok" },
    ]);
  });
});

describe("the reviewer fails closed", () => {
  it("is unavailable with no recording and no live runner, and the video cannot be approved", async () => {
    const videoId = await createVideoAt(db, "packaged", { topic: "An unrecorded story" });
    const script = demoScript(DEMO_TOPICS[0]);
    const draft = offlinePackage({ ...script, workingTitle: "An unrecorded story" });
    const seen: AgentRequest<unknown>[] = [];
    const runner = createOfflineRunner({ db });
    const spy: AgentRunner = {
      mode: runner.mode,
      run: (request) => {
        seen.push(request as AgentRequest<unknown>);
        return runner.run(request);
      },
    };

    await expect(reviewVideo(spy, videoId, reviewerInput(script, draft))).rejects.toBeInstanceOf(
      AgentUnavailableError,
    );
    // No invented scores: the reviewer offers the runner nothing to fall back to.
    expect(seen).toHaveLength(1);
    expect(seen[0]!.offline).toBeUndefined();
    expect(seen[0]!.images).toEqual(["frame-1.png", "cover-0.png", "cover-1.png", "cover-2.png"]);
    const { rows } = await db.query("SELECT model, status FROM agent_runs WHERE video_id=$1", [
      videoId,
    ]);
    expect(rows).toEqual([{ model: null, status: "error" }]);

    // What the review stage does with that error, and what an operator can then do.
    const opts = { actor: "test" };
    await expect(applyVideoEvent(db, videoId, { type: "review_passed" }, opts)).rejects.toThrow();
    await applyVideoEvent(db, videoId, { type: "escalated", reason: "reviewer_unavailable" }, opts);
    await expect(
      applyVideoEvent(db, videoId, { type: "human_released", to: "reviewed" }, opts),
    ).rejects.toThrow(/no review is on file/);
  });
});

describe("the packager's offline fallback", () => {
  const script: Script = {
    language: "en",
    styleSlug: "news-in-24-hours",
    workingTitle: "Kestrel 3 halves its hosted price — what it means for your bill",
    lines: [
      { id: "L1", beat: "hook", text: "Kestrel cut its hosted price today.", claims: [] },
      { id: "L2", beat: "rundown", text: "Check your monthly usage first.", claims: [] },
      { id: "L3", beat: "sign-off", text: "Follow us for the next test.", claims: [] },
    ],
    sources: [
      {
        url: "https://kestrel.example/release",
        title: "Kestrel 3 pricing drops 50% for 2027",
        publisher: "Kestrel Labs",
      },
    ],
  };

  it("builds a plain valid package from the script and marks it as a fallback", async () => {
    const videoId = await createVideoAt(db, "rendered", { topic: "Kestrel pricing" });
    const { draft, fallback } = await draftPackage(createOfflineRunner({ db }), videoId, script);
    expect(fallback).toBe(true);
    expect(PackageDraft.parse(draft)).toEqual(draft);
    expect(draft).toEqual(offlinePackage(script));
    // The working title has a number the narration never says, so it cannot be a title.
    expect(draft.titles.map((t) => t.title)).not.toContain(script.workingTitle);
    expect(winningTitle(draft)).toBe("Kestrel cut its hosted price today.");
    const copy = [...draft.titles.map((t) => t.title), draft.summary, ...draft.thumbnails];
    expect(copy.join(" ")).not.toMatch(/\d/);
    expect(draft.summary).toContain("Check your monthly usage first.");
    const { rows } = await db.query("SELECT model, status FROM agent_runs WHERE video_id=$1", [
      videoId,
    ]);
    expect(rows).toEqual([{ model: "offline", status: "ok" }]);
  });

  it("takes its titles from the working title when it has no unspoken numbers", () => {
    const draft = offlinePackage(demoScript(DEMO_TOPICS[0]));
    expect(winningTitle(draft)).toBe("India’s rules for app — Would this change how you work");
    expect(draft.titles[1]!.title).toBe("India’s rules for app");
    expect(draft.hashtags).toEqual(["#India", "#rules", "#app"]);
  });

  it("is not used when a recording exists", async () => {
    const videoId = await createVideoAt(db, "rendered", { topic: "Recorded" });
    const { fallback } = await draftPackage(
      createOfflineRunner({ db }),
      videoId,
      demoScript(DEMO_TOPICS[2]),
      "Tech in 24",
    );
    expect(fallback).toBe(false);
  });
});
