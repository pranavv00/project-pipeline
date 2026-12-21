import { z } from "zod";
import { Mood, type FilmPlan } from "./film";
import { ScoreStyleId } from "./look-pack";

// Times are relative to the chapter. Segments play consecutively.
// https://zod.dev/api#objects
const ScoreHit = z.enum(["boom", "impact", "bell"]);
const ms = z.int().nonnegative();
const segment = z
  .strictObject({
    style: ScoreStyleId,
    mood: Mood,
    durationMs: z.int().positive(),
    sections: z.array(ms).min(1),
    hits: z.array(z.strictObject({ atMs: ms, cue: ScoreHit })),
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

/** Section starts from scene times: whole milliseconds, opening at zero, strictly increasing. */
function sectionsFrom(starts: readonly number[], fromMs: number, durationMs: number) {
  const inside = starts.map((t) => Math.round(t) - fromMs).filter((t) => t > 0 && t < durationMs);
  return [...new Set([0, ...inside])].sort((a, b) => a - b);
}

/** One segment per spoken chapter, in its look's style and its mood, together covering the whole soundtrack. */
export function scorePlanForFilm(film: FilmPlan, durationMs: number, seed = 1843): ScorePlan {
  const total = Math.round(durationMs);
  const spoken = film.chapters.filter((c) => c.scenes.length);
  const starts = spoken.map((c, i) => (i ? Math.round(c.scenes[0]!.startMs) : 0));
  return ScorePlan.parse({
    seed,
    segments: spoken.map(({ chapter, look, scenes, cues }, i) => {
      const from = starts[i]!;
      const length = (starts[i + 1] ?? total) - from;
      return {
        style: look.score,
        mood: chapter.mood,
        durationMs: length,
        sections: sectionsFrom(
          scenes.map((s) => s.startMs),
          from,
          length,
        ),
        hits: cues.flatMap(({ name, atMs }) => {
          const cue = ScoreHit.safeParse(name);
          const at = Math.round(atMs) - from;
          return cue.success && at >= 0 && at < length ? [{ cue: cue.data, atMs: at }] : [];
        }),
      };
    }),
  });
}

/** The quiet bed under a short video, changing with its scenes. */
export function scorePlanForShort(
  scenes: readonly { startMs: number }[],
  durationMs: number,
  seed = 1843,
): ScorePlan {
  const length = Math.round(durationMs);
  return ScorePlan.parse({
    seed,
    segments: [
      {
        style: "neutral_bed",
        mood: "neutral",
        durationMs: length,
        sections: sectionsFrom(
          scenes.map((s) => s.startMs),
          0,
          length,
        ),
        hits: [],
      },
    ],
  });
}
