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

it("rejects invented numbers and URLs inside package tags and hashtags", async () => {
  for (const [field, value, reason] of [
    ["tags", "99% discount", /only numbers/],
    ["hashtags", "#save99percent", /only numbers/],
    ["hashtags", "#TechIn24Discount", /only numbers/],
    ["tags", "https://spam.example", /links/],
    ["hashtags", "#https://spam.example", /hashtags/],
    ["tags", "click here", /clickbait/],
    ["hashtags", "#clickhere", /clickbait/],
    ["hashtags", "#Shocking_Truth", /clickbait/],
  ] as const) {
    const bad = { ...draft, [field]: [value] };
    const runner = createOfflineRunner({
      db,
      clock,
      script: { packager: Array(3).fill({ output: bad }) },
    });
    const result = packageVideo(runner, videoId, makeScript());
    await expect(result, value).rejects.toBeInstanceOf(AgentOutputError);
    await expect(result, value).rejects.toThrow(reason);
  }
});

it("accepts the channel's own name as a label, and nothing built on it", async () => {
  const own = { ...draft, tags: ["tech in 24"], hashtags: ["#TechIn24"] };
  const packager = (output: typeof draft) =>
    createOfflineRunner({ db, clock, script: { packager: Array(3).fill({ output }) } });
  // The brand's name holds a number that is not in the narration. As its own label it is allowed.
  await expect(
    packageVideo(packager(own), videoId, makeScript(), "Tech in 24"),
  ).resolves.toMatchObject({ hashtags: ["#TechIn24"] });
  // Without the brand, or for another brand, the same labels are an invented figure.
  await expect(packageVideo(packager(own), videoId, makeScript())).rejects.toThrow(/only numbers/);
  await expect(packageVideo(packager(own), videoId, makeScript(), "Science in 60")).rejects.toThrow(
    /only numbers/,
  );
  // The name does not make its number free to use elsewhere.
  const stretched = { ...draft, tags: ["tech in 24"], hashtags: ["#TechIn24Discount"] };
  await expect(
    packageVideo(packager(stretched), videoId, makeScript(), "Tech in 24"),
  ).rejects.toThrow(/only numbers/);
});
