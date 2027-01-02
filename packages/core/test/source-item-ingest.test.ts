import { expect, it } from "vitest";
import { MAX_SOURCE_SUMMARY, MAX_SOURCE_TITLE, SourceItem } from "../src/research";

const item = (fields: Partial<Record<"title" | "summary" | "author", string>>) =>
  SourceItem.parse({
    source: "rss",
    sourceItemId: "a",
    url: "https://feed.example/a",
    title: "Title",
    ...fields,
  });

it("drops terminal escapes, control and bidi override characters from outside text", () => {
  const parsed = item({
    title: "Open model \x1b]0;OWNED\x07\x1b[31mRED\x1b[0m \u202Egnp.exe\u0007\u009b",
    summary: "Line one\nline two\ttab \u2066hidden\u2069 \u200F",
    author: "Bad\x00 actor\u202D",
  });
  expect(parsed.title).toBe("Open model RED gnp.exe");
  expect(parsed.summary).toBe("Line one\nline two\ttab hidden ");
  expect(parsed.author).toBe("Bad actor");
});

it("keeps the joiners that Devanagari and emoji need", () => {
  expect(item({ title: "क्\u200Dष 👩\u200D💻 र\u200C" }).title).toBe("क्\u200Dष 👩\u200D💻 र\u200C");
});

it("caps title and summary length at ingest", () => {
  const parsed = item({ title: "t".repeat(100_000), summary: "s".repeat(1_000_000) });
  expect(parsed.title).toHaveLength(MAX_SOURCE_TITLE);
  expect(parsed.summary).toHaveLength(MAX_SOURCE_SUMMARY);
});

it("refuses a title that is only control characters", () => {
  expect(
    SourceItem.safeParse({
      source: "rss",
      sourceItemId: "a",
      url: "https://a.example/",
      title: "\x1b\u202E",
    }).success,
  ).toBe(false);
});
