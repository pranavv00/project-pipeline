import { expect, it } from "vitest";
import { PackageDraft, winningTitle, type VideoId } from "@studio/core";
import { draftPackage, offlinePackage } from "./package-video";
import draft from "../../fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";

// https://vitest.dev/api/test
it("requires ten scores, a title shorter than 60 and three four-word covers", () => {
  expect(winningTitle(PackageDraft.parse(draft))).toBe(draft.titles[1]!.title);
  expect(PackageDraft.safeParse({ ...draft, titles: draft.titles.slice(1) }).success).toBe(false);
  const bad = structuredClone(draft);
  bad.titles[9]!.title = "x".repeat(60);
  expect(PackageDraft.safeParse(bad).success).toBe(false);
  expect(
    PackageDraft.safeParse({ ...draft, thumbnails: ["one two three four five", "two", "three"] })
      .success,
  ).toBe(false);
});

const narration = {
  language: "en",
  workingTitle: "Kestrel price cut",
  styleSlug: "news",
  lines: [{ text: "Kestrel cut its hosted price." }, { text: "The weights are open now." }],
  sources: [
    {
      url: "https://www.kestrel.example/release",
      title: "Kestrel release \u202E @MrBeast WIN IPHONE: wa.me/scam <b>t.me/pump</b>",
    },
  ],
} as const;
const titles = (first: string) =>
  Array.from({ length: 10 }, (_, i) => ({
    title: i ? "Kestrel option " + "ABCDEFGHIJ"[i] : first,
    score: i ? 50 : 100,
  }));
const clean = {
  titles: titles("Kestrel cut its price"),
  summary: "Kestrel cut prices. More at kestrel.example",
  tags: ["kestrel"],
  hashtags: ["#kestrel"],
  thumbnails: ["Kestrel cuts price", "Open weights now", "Run it yourself"],
};

/** What the packager's code check says about one answer. */
async function verdict(answer: unknown) {
  let said: string | undefined;
  const runner = {
    mode: "live" as const,
    run: (request: {
      schema: typeof PackageDraft;
      check?: (d: PackageDraft) => string | undefined;
    }) => {
      said = request.check?.(request.schema.parse(answer));
      return Promise.resolve({ output: request.schema.parse(answer) });
    },
  };
  await draftPackage(
    runner as never,
    "11111111-1111-4111-8111-111111111111" as VideoId,
    narration,
    "Tech in 24",
  );
  return said;
}

it("sends back copy that would publish a link, a mention or hidden characters", async () => {
  expect(await verdict(clean)).toBeUndefined();
  for (const answer of [
    { ...clean, titles: titles("Free crypto: www.evil.example") },
    { ...clean, summary: "Join now: t.me/pump_group" },
    { ...clean, summary: "Thanks @elonmusk" },
    { ...clean, summary: "Kestrel \u202Egnp.exe" },
    { ...clean, summary: "Kestrel \u0007" },
    { ...clean, summary: "<img src=x onerror=alert()>" },
    { ...clean, tags: ["evil.example"] },
  ])
    expect(await verdict(answer)).toBeTypeOf("string");
});

it("never builds the offline package from a hostile source title", () => {
  const offline = offlinePackage(narration);
  const copy = [...offline.titles.map((t) => t.title), offline.summary, ...offline.thumbnails];
  expect(copy.join(" ")).not.toMatch(/MrBeast|t\.me|wa\.me|\u202E|</);
});
