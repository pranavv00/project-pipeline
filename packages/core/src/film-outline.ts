import { z } from "zod";
import { Chapter } from "./film";
import { YearRange } from "./parts";
import { numbersIn } from "./facts";
import { LookPackId } from "./look-pack";

export const MAX_FILM_CHAPTERS = 20;

/** The outliner's answer. Ids, numbers and the closing credits are added by code. */
export const FilmOutline = z.strictObject({
  title: z.string().trim().min(1).max(100),
  /** One spoken sentence that makes someone stay, said over the opening montage. */
  hook: z.string().trim().min(1).max(160),
  /** The span every chapter's years sit inside. */
  ruler: YearRange,
  chapters: z
    .array(
      z.strictObject({
        kind: z.enum(["cold_open", "chapter", "epilogue"]),
        title: Chapter.shape.title,
        years: YearRange.optional(),
        look: LookPackId,
        mood: Chapter.shape.mood,
        /** How long its narration runs. */
        seconds: z.int().min(10).max(240),
        /** What it must establish, each a thing the writer can source. */
        cover: z.array(z.string().trim().min(1).max(160)).min(1).max(6),
      }),
    )
    .min(1)
    .max(MAX_FILM_CHAPTERS),
});
export type FilmOutline = z.infer<typeof FilmOutline>;

export interface FilmTarget {
  /** Numbered chapters, when the operator asked for a count. */
  chapters?: number;
  seconds: { min: number; max: number };
  lookPacks: readonly LookPackId[];
}

/** Everything wrong with an outline, as sentences the outliner can act on. */
export function validateOutline(outline: FilmOutline, target: FilmTarget): string[] {
  const problems: string[] = [];
  const { ruler, chapters } = outline;
  if (ruler.from >= ruler.to) problems.push("Set a ruler whose first year is before its last.");
  const order = chapters.map((c) => c.kind).join(" ");
  if (!/^(cold_open )?chapter( chapter)*( epilogue)?$/.test(order))
    problems.push("Order it as an optional cold_open, then chapters, then an optional epilogue.");
  const numbered = chapters.filter((c) => c.kind === "chapter").length;
  if (target.chapters !== undefined && numbered !== target.chapters)
    problems.push(`Write exactly ${target.chapters} entries of kind chapter, not ${numbered}.`);
  if (numbersIn(outline.hook).length || /["“”„«»]/.test(outline.hook))
    problems.push("Write the hook without numbers or quotation marks.");
  const seconds = chapters.reduce((sum, c) => sum + c.seconds, 0);
  if (seconds < target.seconds.min || seconds > target.seconds.max)
    problems.push(
      `The chapters add up to ${seconds} s. Aim for ${target.seconds.min} to ${target.seconds.max} s.`,
    );
  for (const { title, look, years } of chapters) {
    if (!target.lookPacks.includes(look))
      problems.push(
        `"${title}" uses the look ${look}. Use one of: ${target.lookPacks.join(", ")}.`,
      );
    if (years && (years.from > years.to || years.from < ruler.from || years.to > ruler.to))
      problems.push(`"${title}" needs years in order and inside the ruler.`);
  }
  return problems;
}

/** The outline as film chapters: stable ids, and numbers only on numbered chapters. */
export function outlineChapters(outline: FilmOutline): Chapter[] {
  let number = 0;
  return outline.chapters.map(({ kind, title, years, look, mood }, i) => ({
    id: `C${i + 1}`,
    kind,
    ...(kind === "chapter" ? { number: ++number } : {}),
    title,
    ...(years ? { years } : {}),
    look,
    mood,
  }));
}

/** The outlined chapters between a spoken hook, when there is one, and the closing credits. */
export function filmChapters(outline: FilmOutline, hook: boolean): Chapter[] {
  const chapters = outlineChapters(outline);
  const [first, last] = [chapters[0]!, chapters.at(-1)!];
  const opening: Chapter = {
    id: "C0",
    kind: "hook",
    title: "Opening",
    look: first.look,
    mood: "tense",
  };
  return [
    ...(hook ? [opening] : []),
    ...chapters,
    {
      id: `C${chapters.length + 1}`,
      kind: "credits",
      title: "Sources",
      look: last.look,
      mood: "hopeful",
    },
  ];
}
