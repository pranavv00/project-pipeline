import { expect, it } from "vitest";
import { copyProblem, namedHosts, PackageDraft, youtubeTagsLength } from "../src/index";

const draft = {
  titles: Array.from({ length: 10 }, (_, i) => ({
    title: "Kestrel option " + "ABCDEFGHIJ"[i],
    score: 50,
  })),
  summary: "Kestrel cut prices.",
  tags: ["kestrel"],
  hashtags: ["#kestrel"],
  thumbnails: ["Kestrel cuts price", "Open weights now", "Run it yourself"],
};

const cited = ["kestrel.example"];

it.each([
  ["a bare domain", "Free crypto: www.evil.example"],
  ["a short link", "Join t.me/pump_group now"],
  ["a link with a scheme", "See ftp://files.evil.example"],
  ["a domain hidden by a zero-width space", "evil\u200B.example"],
  ["a fullwidth domain", "evil．example"],
  ["a mention", "Thanks @elonmusk"],
  ["a fullwidth mention", "Thanks ＠elonmusk"],
  ["a bidi override", "Kestrel \u202Egnp.exe"],
  ["a bell", "Kestrel\u0007"],
  ["an escape", "Kestrel \x1b[31m"],
  ["a tag", "<img src=x onerror=alert()>"],
])("refuses %s", (_, text) => {
  expect(copyProblem(text, cited)).toBeTypeOf("string");
});

it.each([
  "Kestrel cut its hosted price by half",
  "Node.js and Next.js teams can run it, e.g. on one GPU",
  "Version 2.5 is 3.5% faster. Read more at kestrel.example",
  "Line one\nline two",
  "हिंदी में क्\u200Dष",
])("accepts %j", (text) => {
  expect(copyProblem(text, cited)).toBeUndefined();
});

it("counts tags the way YouTube does", () => {
  expect(youtubeTagsLength(["ai", "open model"])).toBe(2 + 1 + 12);
  expect(PackageDraft.safeParse({ ...draft, tags: ["kestrel", "a".repeat(600)] }).success).toBe(
    false,
  );
  expect(PackageDraft.safeParse({ ...draft, tags: Array(70).fill("kestrel") }).success).toBe(false);
  expect(PackageDraft.safeParse(draft).success).toBe(true);
});

it("checks 1 MB of hostile copy in well under a second", () => {
  for (const text of ["a.".repeat(1 << 19), "a:".repeat(1 << 19), "a@".repeat(1 << 19)]) {
    const start = performance.now();
    copyProblem(text, cited);
    expect(performance.now() - start).toBeLessThan(500);
  }
});

it("refuses a tag YouTube would drop without a word", () => {
  const fits = (tags: string[]) => PackageDraft.safeParse({ ...draft, tags }).success;
  expect(fits(["kestrel", "x"])).toBe(false);
  expect(fits(["kestrel", "k".repeat(101)])).toBe(false);
  expect(fits(["kestrel", "k".repeat(100)])).toBe(true);
});

it("lets copy name what the video itself says, such as a product with a dot", () => {
  const said = namedHosts("Aaj ASP.NET 10 aur Socket.IO ki baat. Channel: Finshots.in");
  expect(copyProblem("ASP.NET 10 kya badla", said)).toBeUndefined();
  expect(copyProblem("Socket.IO 5 is out", said)).toBeUndefined();
  expect(copyProblem("Finshots.in explains", said)).toBeUndefined();
  expect(copyProblem("Join evil.example today", said)).toBe("Remove the web address evil.example.");
});
