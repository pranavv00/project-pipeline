import { afterAll, beforeAll, expect, it } from "vitest";
import { ManualClock, Script, type VideoId } from "@studio/core";
import { createVideo, DEMO_BRAND_ID, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { AgentOutputError, createOfflineRunner, packageVideo } from "../src/index";
import draft from "../fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";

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

function script(language: "en" | "hi", text: string) {
  const sourceUrl = "https://kestrel.example/release";
  return Script.parse({
    language,
    styleSlug: "news-in-24-hours",
    workingTitle: "Kestrel pricing",
    sources: [{ url: sourceUrl, title: "Hosted pricing", publisher: "Kestrel Labs" }],
    lines: [
      { id: "L1", beat: "hook", text: "Kestrel pricing" },
      {
        id: "L2",
        beat: "rate",
        text,
        claims: [{ text, sourceUrl, figure: { label: "Price cut", value: 50, unit: "%" } }],
      },
      { id: "L3", beat: "end", text: "Check your usage" },
    ],
  });
}

function withTitle(title: string) {
  const answer = structuredClone(draft);
  answer.titles[1]!.title = title;
  return answer;
}

async function attempt(language: "en" | "hi", narration: string, title: string) {
  const runner = createOfflineRunner({
    db,
    clock,
    script: { packager: Array(3).fill({ output: withTitle(title) }) },
  });
  return packageVideo(runner, videoId, script(language, narration));
}

it("refuses a title with a number the narration never says, after three attempts", async () => {
  await expect(
    attempt("en", "Kestrel cut rates by 50%", "Kestrel cut rates by 90%"),
  ).rejects.toBeInstanceOf(AgentOutputError);
  await expect(
    attempt("en", "Kestrel cut rates by 50%", "Kestrel price cut: click here"),
  ).rejects.toBeInstanceOf(AgentOutputError);
});

// The number check matches only ASCII digits (\d), so an invented figure written in Devanagari
// digits, the normal script for a Hindi brand, passes into the package title unchecked.
it.fails("refuses an invented figure written in Devanagari digits", async () => {
  await expect(
    attempt("hi", "केस्ट्रेल ने दाम ५०% घटाए", "केस्ट्रेल ने दाम ९०% घटाए"),
  ).rejects.toBeInstanceOf(AgentOutputError);
});
