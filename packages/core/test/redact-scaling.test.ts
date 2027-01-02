import { expect, it } from "vitest";
import { redact } from "../src/log";

// Every agent prompt is redacted, and prompts carry feed text, so a hostile
// summary must not be able to stall the event loop.
const MB = 1 << 20;
const shapes: Record<string, string> = {
  dotted: "a.".repeat(MB / 2),
  dashed: "a-".repeat(MB / 2),
  plussed: "a+".repeat(MB / 2),
  digits: "1".repeat(MB),
  colons: "a:".repeat(MB / 2),
  schemes: "http://" + "a:".repeat(MB / 2),
  quotes: '"a" '.repeat(MB / 4),
  params: "a.b-c".repeat(MB / 5) + "=x",
};

it.each(Object.entries(shapes))("redacts 1 MB of %s text in well under a second", (_, text) => {
  const start = performance.now();
  redact({ text });
  expect(performance.now() - start).toBeLessThan(500);
});

it("still finds a secret after a long run of name characters", () => {
  expect(redact("1.password=hunter2 x.token=abc")).toBe("1.password=[redacted] x.token=[redacted]");
});
