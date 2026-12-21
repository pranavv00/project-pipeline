import { PARTS, type PartKind, type ScenePlan, type ScenePlanProblem } from "./scene";
import type { Script } from "./script";
import { normalizeText } from "./text";

/** Compare complete numbers, including Indian groupings and Devanagari digits. */
export function numbersIn(text: string): number[] {
  const digits = normalizeText(text)
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/−/g, "-");
  return Array.from(digits.matchAll(/(?<!\d)-?(?:\d+(?:,\d{2,3})*(?:\.\d+)?|\.\d+)/g), (m) =>
    Number(m[0].replaceAll(",", "")),
  );
}

const plain = (text: string) =>
  normalizeText(text)
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const bare = (text: string) => plain(text).replace(/^["'\s]+|["'\s.,!?]+$/g, "");

/** A quotation must be word for word in the passage it cites, and nothing else may wear quote marks. */
export function validateQuotes(
  script: Pick<Script, "sources" | "quotes"> & {
    lines: readonly Pick<Script["lines"][number], "id" | "text">[];
  },
): string[] {
  const passages = new Map(
    script.sources.flatMap((s) => (s.passages ?? []).map((p) => [p.id, plain(p.text)])),
  );
  const quotes = script.quotes ?? [];
  const problems = quotes.flatMap((quote) => {
    const passage = passages.get(quote.passageId);
    if (passage === undefined)
      return [`The quote "${quote.text}" cites ${quote.passageId}, which no source has.`];
    return passage.includes(bare(quote.text))
      ? []
      : [`The quote "${quote.text}" is not word for word in ${quote.passageId}. Copy it exactly.`];
  });
  const known = quotes.map((q) => bare(q.text));
  for (const line of script.lines)
    for (const [, inside] of plain(line.text).matchAll(/"([^"]+)"/g))
      if (!known.some((q) => q.includes(bare(inside!))))
        problems.push(
          `${line.id} puts "${inside}" in quotation marks. Add it to quotes with its passage, or say it in your own words without marks.`,
        );
  return problems;
}

/** Text without the parts that quotation marks show to be one of the script's quotes. */
export function withoutQuotes(text: string, quotes: Script["quotes"] = []): string {
  const known = quotes.map((q) => bare(q.text));
  return plain(text).replace(/"([^"]+)"/g, (all, inside: string) =>
    known.some((q) => q.includes(bare(inside))) ? " … " : all,
  );
}

/** Parts whose numbers are the workings of a drawn machine, a game or a program, not facts. */
const WORKINGS: ReadonlySet<PartKind> = new Set(["system", "network", "game", "language", "code"]);
/** Props that place something rather than state it. */
const PLACEMENT = new Set(["at", "seed", "highlightLines"]);

function* shownNumbers(value: unknown): Generator<number> {
  if (typeof value === "number") yield value;
  else if (typeof value === "string") yield* numbersIn(value);
  else if (Array.isArray(value)) for (const v of value) yield* shownNumbers(v);
  else if (value && typeof value === "object")
    for (const [key, v] of Object.entries(value)) if (!PLACEMENT.has(key)) yield* shownNumbers(v);
}

/** Every year, date and number a scene shows must be said or claimed in the scene's own chapter. */
export function onScreenFacts(
  plan: Pick<ScenePlan, "scenes">,
  script: Pick<Script, "lines">,
): ScenePlanProblem[] {
  const chapterOf = new Map(script.lines.map((l) => [l.id, l.chapterId]));
  const known = new Map<string | undefined, Set<number>>();
  for (const line of script.lines) {
    const set = known.get(line.chapterId) ?? new Set();
    known.set(line.chapterId, set);
    for (const text of [line.text, ...line.claims.map((c) => c.text)])
      for (const n of numbersIn(text)) set.add(Math.abs(n));
    for (const { figure } of line.claims)
      if (figure) for (const n of [figure.value, ...numbersIn(figure.label)]) set.add(Math.abs(n));
  }
  return plan.scenes.flatMap((scene) => {
    // The title card is made by code from the checked outline.
    if (scene.component === "chapter_title" || WORKINGS.has(PARTS[scene.component].kind)) return [];
    const allowed = known.get(chapterOf.get(scene.lineIds[0]!));
    const invented = [...new Set(shownNumbers(scene.props))].filter(
      (n) => !allowed?.has(Math.abs(n)),
    );
    return invented.length
      ? [
          {
            sceneId: scene.id,
            problem: `${scene.component} shows ${invented.join(", ")}, which no claim in this chapter gives. Show only sourced numbers.`,
          },
        ]
      : [];
  });
}
