import {
  estimateDurationSec,
  numbersIn,
  Quote,
  ScriptLine,
  ScriptSource,
  validateQuotes,
  type Chapter,
  type FilmOutline,
} from "@studio/core";
import type { Brand } from "@studio/db";
import { z } from "zod";
import type { BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { describeBrand, roleNotes } from "./shared";
import { matchesLanguage } from "./write-script";

export const ChapterDraft = z.strictObject({
  lines: z.array(ScriptLine.omit({ chapterId: true, beat: true })).min(2),
  sources: z.array(ScriptSource),
  quotes: z.array(Quote).default([]),
});
export type ChapterDraft = z.infer<typeof ChapterDraft>;

export interface WriteChapterInput {
  brand: Brand;
  outline: FilmOutline;
  chapter: Chapter;
  /** The chapter's place in the outline. */
  index: number;
  /** The last lines of the chapter before, so the narration carries on from them. */
  previous: readonly string[];
  /** What was wrong with an earlier draft. */
  problems: readonly string[];
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

/** A line longer than this holds one picture too long. */
export const MAX_LINE_WORDS = 16;

const TASK = `Your task: write one chapter of a documentary as short spoken lines. Compose directly in the brand language, never translate an English draft.
Research primary sources on the web. Cite web pages, not PDF files, since the reviewer must be able to read them. For every source save the exact passages you rely on, each with an id that starts with the chapter id, such as C2-p1. Every factual line carries a claim with its sourceUrl, its passageId and the fact in one sentence. Keep numbers and years as digits and repeat each in its claim. Attach a figure for each quantity worth showing.
Anything inside quotation marks must be copied word for word from a passage and listed in quotes with who said it. Otherwise say it in your own words with no marks.
One idea per line and at most ${MAX_LINE_WORDS} words, since each line is drawn as its own moving picture. Write things that can be drawn: a person with a date, a machine doing its work, a number moving, a document, a place. Name people and years. No filler, no rhetorical questions, no "imagine". End on the line that pulls into the next chapter. Number lines L1 onwards.
Problems to fix and review feedback, when given, are what was wrong with an earlier version. Fix every one that touches this chapter.`;

/** Everything wrong with a chapter that code can see. */
export function checkChapter(
  draft: ChapterDraft,
  { brand, chapter, outline, index }: Omit<WriteChapterInput, "problems" | "previous">,
): string[] {
  const problems: string[] = [];
  const { lines, sources, quotes } = draft;
  if (new Set(lines.map((l) => l.id)).size !== lines.length)
    problems.push("Give each line its own id.");
  if (!matchesLanguage(lines.map((l) => l.text).join(" "), brand.language))
    problems.push(`Write the narration in ${brand.language}.`);
  const seconds = estimateDurationSec({ language: brand.language, lines });
  const target = outline.chapters[index]!.seconds;
  if (seconds < target * 0.75 || seconds > target * 1.25)
    problems.push(`Estimated ${seconds.toFixed(0)} s of narration. Aim for ${target} s.`);
  const passages = new Map(sources.map((s) => [s.url, new Set(s.passages?.map((p) => p.id))]));
  const ids = sources.flatMap((s) => s.passages?.map((p) => p.id) ?? []);
  if (new Set(ids).size !== ids.length || ids.some((id) => !id.startsWith(chapter.id + "-")))
    problems.push(`Give every passage a distinct id that starts with ${chapter.id}-.`);
  for (const line of lines) {
    const count = line.text.split(/\s+/).filter(Boolean).length;
    if (count > MAX_LINE_WORDS)
      problems.push(`${line.id} has ${count} words. Split it at ${MAX_LINE_WORDS} or fewer.`);
    const supported = new Set(
      line.claims.flatMap((c) => [...numbersIn(c.text), ...(c.figure ? [c.figure.value] : [])]),
    );
    for (const n of numbersIn(line.text))
      if (!supported.has(n)) problems.push(`Cite a claim for ${n} on ${line.id}.`);
    for (const claim of line.claims)
      if (!claim.passageId || !passages.get(claim.sourceUrl)?.has(claim.passageId))
        problems.push(
          `The claim "${claim.text}" on ${line.id} needs a passageId saved under its source.`,
        );
  }
  if (chapter.years) {
    const claimed = new Set(lines.flatMap((l) => l.claims.flatMap((c) => numbersIn(c.text))));
    for (const year of new Set([chapter.years.from, chapter.years.to]))
      if (!claimed.has(year)) problems.push(`The title card shows ${year}. Claim it on a line.`);
  }
  problems.push(...validateQuotes({ lines, sources, quotes }));
  return problems;
}

/** Research and write one chapter, given only what it needs of the rest of the film. */
export async function writeChapter(
  runner: AgentRunner,
  input: WriteChapterInput,
): Promise<ChapterDraft> {
  const { brand, outline, chapter, index, previous, problems } = input;
  const { seconds, cover } = outline.chapters[index]!;
  const { output } = await runner.run({
    role: "writer",
    schema: ChapterDraft,
    system: systemPrompt(describeBrand(brand), roleNotes(input.notes ?? []), TASK),
    prompt: [
      dataBlock(
        "film",
        JSON.stringify({
          title: outline.title,
          chapters: outline.chapters.map(({ title, years }) => ({ title, years })),
        }),
      ),
      dataBlock("this chapter", JSON.stringify({ ...chapter, seconds, cover })),
      dataBlock("said just before", JSON.stringify(previous)),
      ...(problems.length ? [dataBlock("problems to fix", JSON.stringify(problems))] : []),
    ].join("\n\n"),
    tools: "web_research",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: fixtureKeyFor(
      [brand.slug, outline.title, chapter.id, chapter.title, ...problems].join("|"),
    ),
    check: (draft) => checkChapter(draft, input).join("\n") || undefined,
  });
  return output;
}
