import {
  FilmOutline,
  validateOutline,
  type FilmTarget,
  type FormatBrief,
  type LookPackId,
} from "@studio/core";
import type { Brand } from "@studio/db";
import type { BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { describeBrand, roleNotes } from "./shared";

/** When to reach for each look. The outliner picks by id and never invents one. */
export const LOOK_NOTES: Record<LookPackId, string> = {
  engraving: "Sepia paper and engraved lines. The 1600s to the 1930s.",
  photo_print: "Black and white prints with a slow camera. The 1940s to the 1960s.",
  crt_green: "A green terminal. Early computing, the 1960s and 1970s.",
  amber_crt: "An amber screen. The 1980s, arcades, home computers, booms.",
  winter: "Icy and quiet. Failures, freezes, losses, waiting.",
  neural_navy: "Dark navy with cyan and gold light. Networks, AI, space, the present.",
  studio_clean: "Light and plain. Any topic with no era.",
  newsroom: "Bold red and black headlines. Breaking events, politics, scandals.",
  "one-chart-proof": "Chart paper. A chapter carried by one number.",
  "policy-to-wallet": "Warm and practical. Money, rules, household costs.",
  "myth-vs-ledger": "Dark with a stamp. A claim put on trial.",
  "minute-in-code": "A code editor. Software and how it works.",
  "paper-trail": "Documents on a desk. Contracts, filings, evidence.",
};

export interface OutlineFilmInput {
  brand: Brand;
  topic: string;
  angle: string;
  brief?: FormatBrief;
  target: FilmTarget;
  lessons: readonly string[];
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

const TASK = `Your task: outline a documentary told entirely with drawn motion graphics and one narrator. Research the topic on the web first. Find the turn in the story and build toward it. Each chapter needs one idea, one tension and a reason to keep watching the next.
Give every chapter a title of a few plain words, the years it covers when it has any, the look that fits its era or mood, a mood for the score, its spoken length in seconds, and the facts it must establish. List only facts a primary source can prove. Change the look when the era changes, not every chapter for its own sake.
The hook is one spoken sentence under 25 words. It states a real stake or contradiction from the story, with no question, no "in this video" and no number you have not verified.
Write titles and the hook in the brand language.`;

/** Plan a film's chapters, looks and moods from research. */
export async function outlineFilm(
  runner: AgentRunner,
  input: OutlineFilmInput,
): Promise<FilmOutline> {
  const { brand, topic, angle, brief, target, lessons } = input;
  const looks = target.lookPacks.map((id) => [id, LOOK_NOTES[id]]);
  const { output } = await runner.run({
    role: "film_outliner",
    schema: FilmOutline,
    system: systemPrompt(describeBrand(brand), roleNotes(input.notes ?? []), TASK),
    prompt: [
      `Looks: ${JSON.stringify(looks)}`,
      `Total length ${target.seconds.min} to ${target.seconds.max} seconds.${target.chapters === undefined ? "" : ` Exactly ${target.chapters} chapters of kind chapter.`}`,
      dataBlock("topic", JSON.stringify({ topic, angle, brief, lessons })),
    ].join("\n\n"),
    tools: "web_research",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: fixtureKeyFor(
      [brand.slug, topic, angle, target.chapters ?? "", target.seconds.max, ...lessons].join("|"),
    ),
    check: (outline) => validateOutline(outline, target).join("\n") || undefined,
  });
  return output;
}
