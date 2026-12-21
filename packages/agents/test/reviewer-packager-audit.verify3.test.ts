// Third verification pass: reviewer image forwarding and packager copy checks.
// https://vitest.dev/api/
import { afterAll, beforeAll, expect, it } from "vitest";
import { ManualClock, Script, type VideoId } from "@studio/core";
import { createVideo, DEMO_BRAND_ID, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import {
  AgentOutputError,
  createOfflineRunner,
  packageVideo,
  reviewVideo,
  type AgentRequest,
  type AgentRunner,
} from "../src/index";
import draft from "../fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";
import reviewRecording from "../fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json";

let db: Db;
let videoId: VideoId;
const clock = new ManualClock("2026-12-21T00:00:00Z");

beforeAll(async () => {
  db = await createTestDb();
  ({ videoId } = await createVideo(
    db,
    { brandId: DEMO_BRAND_ID, topic: "Kestrel" },
    { actor: "test", at: clock.now() },
  ));
});
afterAll(() => db.close());

function makeScript() {
  const sourceUrl = "https://kestrel.example/release";
  return Script.parse({
    language: "en",
    styleSlug: "news-in-24-hours",
    workingTitle: "Kestrel pricing",
    sources: [{ url: sourceUrl, title: "Hosted pricing", publisher: "Kestrel Labs" }],
    lines: [
      { id: "L1", beat: "hook", text: "Kestrel pricing" },
      {
        id: "L2",
        beat: "rate",
        text: "Kestrel cut rates by 50%",
        claims: [
          {
            text: "Kestrel cut rates by 50%",
            sourceUrl,
            figure: { label: "Price cut", value: 50, unit: "%" },
          },
        ],
      },
      { id: "L3", beat: "end", text: "Check your usage" },
    ],
  });
}

it("forwards both rendered frames and all three thumbnail images to the reviewer agent", async () => {
  const seen: AgentRequest<unknown>[] = [];
  const base = createOfflineRunner({
    db,
    clock,
    script: { reviewer: [{ output: reviewRecording }] },
  });
  const spy: AgentRunner = {
    mode: base.mode,
    run: (req) => {
      seen.push(req as AgentRequest<unknown>);
      return base.run(req);
    },
  };
  await reviewVideo(spy, videoId, {
    video: { frames: ["frame-a.png", "frame-b.png"], captions: ["Kestrel cut rates by 50%"] },
    package: {
      title: "How Kestrel changed its hosted pricing",
      description: "Desc",
      caption: "Cap",
      tags: ["tech"],
      hashtags: ["#tech"],
      thumbnails: [
        { text: "One", path: "cover-0.png" },
        { text: "Two", path: "cover-1.png" },
        { text: "Three", path: "cover-2.png" },
      ],
    },
    sources: [
      {
        url: "https://kestrel.example/release",
        title: "Hosted pricing",
        publisher: "Kestrel Labs",
        page: "Kestrel cut rates by 50%.",
      },
    ],
  });
  expect(seen).toHaveLength(1);
  expect(seen[0]!.images).toEqual([
    "frame-a.png",
    "frame-b.png",
    "cover-0.png",
    "cover-1.png",
    "cover-2.png",
  ]);
});

// BUG: packageVideo's check() only validates titles, thumbnails and summary; tags and hashtags
// bypass both the invented-number check and the URL/clickbait check.
it.fails("rejects invented numbers and URLs inside package tags and hashtags", async () => {
  const bad = structuredClone(draft);
  bad.tags = ["99% discount", "https://spam.example"];
  bad.hashtags = ["#clickhere", "#save99percent"];
  const runner = createOfflineRunner({
    db,
    clock,
    script: { packager: Array(3).fill({ output: bad }) },
  });
  await expect(packageVideo(runner, videoId, makeScript())).rejects.toBeInstanceOf(
    AgentOutputError,
  );
});
