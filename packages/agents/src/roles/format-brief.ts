import { copiesWording, COPIED_RUN_WORDS, FormatBrief, type SourceItem } from "@studio/core";
import type { Brand, Style } from "@studio/db";
import { renderNotes, type BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { describeBrand, describeItem } from "./shared";

export interface FormatBriefInput {
  brand: Brand;
  /** The brand's own styles. The brief must pick one of them. */
  styles: readonly Style[];
  item: SourceItem;
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

const TASK = `Your task: you are the analyst. Study one trending item and write a format brief for a new, original video of ours on the same topic.

The brief describes why the item works and how our video should be shaped: the kind of hook, the beats in order, the length, a title pattern, a thumbnail pattern, why it works, and the gap our video can fill that the item left open. Then pick the brand style that suits the topic.

Write every field in your own words. Never repeat a run of ${COPIED_RUN_WORDS} or more of the item's words, and never quote its title. Describe its shape, not its sentences: the writer will never see the item, only your brief and the facts.`;

function describeStyles(styles: readonly Style[]): string {
  return styles
    .map((s) =>
      [
        `Style "${s.slug}" (${s.name}): ${s.description}`,
        `  length ${s.spec.lengthSec.min} to ${s.spec.lengthSec.max} s, ${s.spec.format}, title pattern: ${s.spec.titlePattern}`,
        `  beats: ${s.spec.beats.map((b) => `${b.name} (${b.purpose})`).join("; ")}`,
      ].join("\n"),
    )
    .join("\n");
}

/** Every text field of a brief, for the copy check. */
function briefTexts(brief: FormatBrief): string[] {
  return [
    brief.hook,
    brief.titlePattern,
    brief.thumbnailPattern,
    brief.whyItWorks,
    brief.gap,
    ...brief.beats.flatMap((b) => [b.name, b.purpose]),
  ];
}

/** What is wrong with a brief that the schema cannot see, or undefined. */
export function checkBrief(
  brief: FormatBrief,
  item: SourceItem,
  styles: readonly Style[],
): string | undefined {
  const source = [item.title, item.summary].filter(Boolean).join("\n");
  const copied = briefTexts(brief).filter((text) => copiesWording(text, source));
  if (copied.length) {
    return `The brief repeats ${COPIED_RUN_WORDS} or more words in a row from the source in: ${copied
      .map((t) => JSON.stringify(t.slice(0, 80)))
      .join(", ")}. Rewrite those fields in your own words.`;
  }
  if (!styles.some((s) => s.slug === brief.styleSlug)) {
    return `styleSlug "${brief.styleSlug}" is not one of the brand's styles: ${styles.map((s) => s.slug).join(", ")}.`;
  }
  return undefined;
}

/** The analyst: a format brief in its own words, retried if it copies the source. */
export async function writeFormatBrief(
  runner: AgentRunner,
  input: FormatBriefInput,
): Promise<FormatBrief> {
  const { brand, styles, item } = input;
  if (styles.length === 0) throw new Error(`brand ${brand.slug} has no styles to brief against`);
  const { output } = await runner.run({
    role: "analyst",
    schema: FormatBrief,
    system: systemPrompt(describeBrand(brand), renderNotes(input.notes ?? []), TASK),
    prompt: `The brand's styles:\n${describeStyles(styles)}\n\nWrite the brief for this item.\n\n${describeItem(item)}`,
    tools: "none",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: fixtureKeyFor(item.sourceItemId),
    offline: () => offlineBrief(item, styles),
    check: (brief) => checkBrief(brief, item, styles),
  });
  return output;
}

const NUMBERS = /\d|₹|\$|%|\b(crore|lakh|million|billion)\b/i;

/**
 * A deterministic brief for any item, built from the chosen style. It uses
 * none of the source's wording, so it always passes the copy check.
 */
export function offlineBrief(item: SourceItem, styles: readonly Style[]): FormatBrief {
  const text = [item.title, item.summary].filter(Boolean).join(" ");
  const numeric = NUMBERS.test(text);
  const byFormat = (format: "short" | "long") => styles.find((s) => s.spec.format === format);
  const style = (numeric ? byFormat("long") : byFormat("short")) ?? styles[0]!;
  const { spec } = style;
  const explainer = spec.format === "long";

  const signal = item.stats?.views
    ? `${item.stats.views.toLocaleString("en-IN")} views`
    : item.stats?.points
      ? `${item.stats.points.toLocaleString("en-IN")} points`
      : undefined;
  const where = item.author ? `${item.author} on ${item.source}` : item.source;

  return {
    hook: numeric
      ? "Open on the one number at the centre of the story, on screen inside the first second, then say in a sentence who it affects."
      : "Open on the consequence for a working developer, in one sentence, before naming the company involved.",
    beats: spec.beats.map((b) => ({ name: b.name, purpose: b.purpose })),
    lengthSec: Math.round((spec.lengthSec.min + spec.lengthSec.max) / 2),
    titlePattern: spec.titlePattern,
    thumbnailPattern: explainer
      ? "The key chart's rising or falling line, one arrow on the turning point, and a question of four words or fewer."
      : "One product shot or logo, one bold number or three-word claim, and the brand colour band along the bottom.",
    whyItWorks: signal
      ? `It drew ${signal} from ${where}, which says the topic itself is pulling. A clear stake for builders and buyers makes people click.`
      : `It is moving on ${where}. A clear stake for builders and buyers makes people click.`,
    gap: "Most coverage reports the announcement. Ours says what it changes for developers and buyers in India this week, with the number that matters shown on screen and every claim sourced.",
    styleSlug: style.slug,
  };
}
