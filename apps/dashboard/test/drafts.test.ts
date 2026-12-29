import { expect, it } from "vitest";
import { draftKey, keepDraft, readDrafts } from "../src/screens/today/drafts";

function memory() {
  const kept = new Map<string, string>();
  return () => ({
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, text: string) => void kept.set(name, text),
    removeItem: (name: string) => void kept.delete(name),
  });
}

it("brings back each video's own words on the next visit, and forgets them once sent", () => {
  const tab = memory();
  tab().setItem("another app", "left alone");
  keepDraft(tab, draftKey("v1", "reject"), "The source is a vendor");
  keepDraft(tab, draftKey("v1", "change"), "Move the caption up");
  keepDraft(tab, draftKey("v2", "change"), "Shorter");
  expect(readDrafts(tab)).toEqual({
    "v1:reject": "The source is a vendor",
    "v1:change": "Move the caption up",
    "v2:change": "Shorter",
  });
  keepDraft(tab, draftKey("v1", "reject"), "");
  keepDraft(tab, draftKey("v1", "change"), "");
  expect(readDrafts(tab)).toEqual({ "v2:change": "Shorter" });
  expect(tab().getItem("another app")).toBe("left alone");
});

it("works on when the browser refuses storage", () => {
  const blocked = () => {
    throw new DOMException("denied", "SecurityError");
  };
  expect(readDrafts(blocked)).toEqual({});
  expect(() => keepDraft(blocked, "v1:reject", "words")).not.toThrow();
});
