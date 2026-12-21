import { z } from "zod";

// Local until lf1 exports Mood and ScoreStyleId.
const Mood = z.enum(["tense", "wonder", "sombre", "hopeful", "neutral", "triumphant"]);
const ScoreStyleId = z.enum([
  "baroque_pluck",
  "tape_fifties",
  "terminal_pulse",
  "winter_drone",
  "fm_eighties",
  "neural_ambient",
  "neutral_bed",
]);

// Times are relative to the chapter. Segments play consecutively.
// https://zod.dev/api#objects
const ms = z.int().nonnegative();
const segment = z
  .strictObject({
    style: ScoreStyleId,
    mood: Mood,
    durationMs: z.int().positive(),
    sections: z.array(ms).min(1),
    hits: z.array(z.strictObject({ atMs: ms, cue: z.enum(["boom", "impact", "bell"]) })),
  })
  .refine(
    ({ sections, hits, durationMs }) =>
      sections[0] === 0 &&
      sections.every((t, i) => t < durationMs && (!i || t > sections[i - 1]!)) &&
      hits.every((h) => h.atMs < durationMs),
    "Sections must increase from zero and all events must be inside the chapter",
  );

export const ScorePlan = z.strictObject({
  seed: ms,
  segments: z.array(segment).min(1),
});
export type ScorePlan = z.infer<typeof ScorePlan>;
export type ScoreSegment = ScorePlan["segments"][number];
