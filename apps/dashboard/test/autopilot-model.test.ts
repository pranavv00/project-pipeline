import { expect, it } from "vitest";
import { ideasTitle, verdictWords } from "../src/screens/autopilot/model";
import { sourceWords } from "../src/ui/format";

const done = { status: "done", stop: null };
const ruled = new Date("2026-12-21T06:00:00Z");
const running = { status: "running", stop: null };

it("counts the ideas the editor ruled on, not the items research read", () => {
  expect(ideasTitle({ ruled: 10, read: 57, runs: [done] })).toBe("10 ideas today");
  expect(ideasTitle({ ruled: 1, read: 57, runs: [done] })).toBe("1 idea today");
  expect(ideasTitle({ ruled: 0, read: 57, runs: [running, undefined] })).toBe(
    "Research is running",
  );
  expect(ideasTitle({ ruled: 0, read: 57, runs: [done] })).toBe("No ideas today");
  expect(ideasTitle({ ruled: 0, read: 0, runs: [undefined] })).toBe("Research has not run today");
});

it("stops saying the editor has an item once its research day is over", () => {
  const item = { verdict: "pending", ruled: null };
  expect(verdictWords(item, { today: true, run: running })[1]).toBe("With the editor");
  expect(verdictWords(item, { today: true, run: done })[1]).toBe("Not picked");
  expect(verdictWords(item, { today: false, run: running })[1]).toBe("Not picked");
  expect(verdictWords({ verdict: "approved", ruled }, { today: true, run: done })[1]).toBe(
    "Approved",
  );
  expect(verdictWords({ verdict: "rejected", ruled }, { today: true, run: done })[1]).toBe(
    "Passed on",
  );
  // Set aside by the scout, so it is no part of the editor's count.
  expect(verdictWords({ verdict: "rejected", ruled: null }, { today: true, run: done })[1]).toBe(
    "Repeat",
  );
});

it("names every source research can poll", () => {
  for (const source of ["x", "linkedin", "google", "google_news", "google_trends"])
    expect(sourceWords(source)).not.toBe(source);
});
