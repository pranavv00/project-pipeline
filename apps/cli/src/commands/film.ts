import type { Command } from "../command";
import { produceVideoCommand } from "./produce";

/** A whole number inside a range, undefined when the flag is absent, or null when it is wrong. */
function count(value: unknown, min: number, max: number): number | undefined | null {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export const filmCommand: Command = {
  name: "film",
  usage:
    'film --brand <slug> --topic "<text>" [--chapters <n>] [--minutes <n>] | film --video <id>',
  summary: "Research, write and render a documentary in chapters, drawn in code.",
  options: {
    brand: { type: "string" },
    topic: { type: "string" },
    video: { type: "string" },
    chapters: { type: "string" },
    minutes: { type: "string" },
  },
  async run(ctx) {
    const { values, fail } = ctx;
    if (!values.topic && !values.video) return fail("film needs --topic <text> or --video <id>");
    const chapters = count(values.chapters, 1, 16);
    if (chapters === null) return fail("--chapters takes a whole number from 1 to 16");
    const minutes = count(values.minutes, 1, 20);
    if (minutes === null) return fail("--minutes takes a whole number from 1 to 20");
    return produceVideoCommand("film", ctx, {
      styleSlug: "documentary",
      film: { chapters, minutes },
    });
  },
};
