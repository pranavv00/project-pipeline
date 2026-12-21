import { z } from "zod";
import { Chapter } from "./film";
import { Language } from "./brand";

/** The writer's output. Everything spoken in a video, with a source for every claim. */

/** Text that is trimmed and cannot be blank. */
const nonBlank = () => z.string().trim().min(1);

/** A page a viewer could open: http or https only, never javascript:, file: or data:. */
const webUrl = () => z.url({ protocol: /^https?$/ });

/** A number the video shows on screen, taken from a claim so it is always sourced. */
export const Figure = z.object({
  label: nonBlank().max(60),
  value: z.number(),
  /** Shown after the value: "%", "crore", "ms". */
  unit: z.string().trim().max(16).optional(),
});
export type Figure = z.infer<typeof Figure>;

export const Claim = z.object({
  /** The fact as stated, in the brand's language. */
  text: nonBlank(),
  /** Where it can be checked. Must be one of the script's sources. */
  sourceUrl: webUrl(),
  /** The saved passage that supports it, under its source. */
  passageId: nonBlank().optional(),
  figure: Figure.optional(),
});
export type Claim = z.infer<typeof Claim>;

/**
 * One or two sentences spoken over one scene. Lines are the unit that voice,
 * captions and scenes all line up on: the voice is synthesised per line, and
 * each scene covers one or more whole lines.
 */
export const ScriptLine = z.object({
  id: z.string().regex(/^L\d+$/, "L1, L2, ..."),
  /** Which beat of the style this line belongs to. */
  chapterId: Chapter.shape.id.optional(),
  beat: nonBlank(),
  /** What is said, written natively in the brand's language. Numbers stay as digits here. */
  text: nonBlank().max(320),
  /** Every factual statement in the line. A line of pure framing has none. */
  claims: z.array(Claim).default([]),
});
export type ScriptLine = z.infer<typeof ScriptLine>;

export const Passage = z.strictObject({ id: nonBlank(), text: nonBlank() });
export type Passage = z.infer<typeof Passage>;
export const Quote = z.strictObject({ text: nonBlank(), who: nonBlank(), passageId: nonBlank() });
export type Quote = z.infer<typeof Quote>;
export const ScriptSource = z.object({
  url: webUrl(),
  title: nonBlank(),
  publisher: nonBlank(),
  passages: z.array(Passage).optional(),
});
export type ScriptSource = z.infer<typeof ScriptSource>;

export const Script = z
  .object({
    chapters: z.array(Chapter).min(1).optional(),
    quotes: z.array(Quote).optional(),
    language: Language,
    styleSlug: nonBlank(),
    /** A working title. The packager writes the published one. */
    workingTitle: nonBlank().max(100),
    lines: z.array(ScriptLine).min(3),
    sources: z.array(ScriptSource).min(1),
  })
  .superRefine((script, ctx) => {
    const known = new Set(script.sources.map((source) => source.url));
    const seen = new Set<string>();
    script.lines.forEach((line, index) => {
      if (seen.has(line.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["lines", index, "id"],
          message: `duplicate line id ${line.id}`,
        });
      }
      seen.add(line.id);
      line.claims.forEach((claim, claimIndex) => {
        if (!known.has(claim.sourceUrl)) {
          ctx.addIssue({
            code: "custom",
            path: ["lines", index, "claims", claimIndex, "sourceUrl"],
            message: "a claim cites a URL that is not in the script's sources",
          });
        }
      });
    });
  });
export type Script = z.infer<typeof Script>;

/** Average speaking rates used to estimate a script's length before the voice exists. */
const WORDS_PER_SECOND: Record<Language, number> = { en: 2.75, hi: 2.5, hinglish: 2.6 };

export function estimateDurationSec(script: {
  language: Language;
  lines: readonly Pick<ScriptLine, "text">[];
}): number {
  const wordCount = script.lines.reduce(
    (sum, line) => sum + line.text.split(/\s+/).filter(Boolean).length,
    0,
  );
  return wordCount / WORDS_PER_SECOND[script.language];
}
