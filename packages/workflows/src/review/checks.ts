import {
  copiesWording,
  normalizeText,
  words,
  type ReviewAnswer,
  type ReviewCheck,
  type Script,
  type VideoPackage,
} from "@studio/core";

export type SourceReader = (url: string) => Promise<string | undefined>;

/** Read only captured pages. Unknown URLs never fall through to the network. */
export function recordedPages(pages: Record<string, string>): SourceReader {
  const index = new Map(Object.entries(pages));
  return (url) => Promise.resolve(index.get(url));
}

export const offlineSources = recordedPages({
  "https://kestrel.example/release":
    "Kestrel Labs reduced hosted rates by 50% for its coding model. We released the weights for users to run it themselves or use our servers. The rate per million tokens drops from ₹200 to ₹100. Our example team uses 40 million tokens monthly, paying ₹4,000 instead of ₹8,000. At 80 million tokens usage the bill returns to ₹8,000. Kestrel ran a coding benchmark.",
});

function numbers(text: string): string[] {
  return (
    normalizeText(text)
      .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
      .replace(/−/g, "-")
      .replace(/(\d)\s+%/g, "$1%")
      .replace(/(?<=\d),(?=\d)/g, "")
      .match(/-?\d+(?:\.\d+)?%?/g) ?? []
  );
}

export interface Evidence {
  package?: Pick<VideoPackage, "title" | "summary" | "caption" | "thumbnails">;
  script: Script;
  captions: string[];
  pages: Map<string, string>;
  quality: string[];
  order: string[];
  history: string[][];
}

/** Conservative lexical checks supplement the independent semantic review. */
export function checkEvidence(
  answer: ReviewAnswer,
  { package: pkg, script, captions, pages, quality, order, history }: Evidence,
): ReviewAnswer {
  const result = structuredClone(answer);
  function lower(check: ReviewCheck, reason: string) {
    const previous = result.scores[check];
    result.scores[check] = {
      score: Math.min(3, previous.score),
      reason: [previous.score < 4 ? previous.reason : "", reason].filter(Boolean).join(" "),
    };
  }
  for (const line of script.lines) {
    const cited = new Set<string>();
    for (const claim of line.claims) {
      const page = pages.get(claim.sourceUrl) ?? "";
      const values = numbers(page);
      // A page may quote several figures. Only those in this claim back its line.
      const claimed = numbers(claim.text);
      claimed.forEach((n) => cited.add(n));
      const missing = claimed.filter((n) => !values.includes(n));
      const figure = claim.figure;
      if (figure) {
        const value = String(figure.value) + (figure.unit === "%" ? "%" : "");
        cited.add(value);
        if (!values.includes(value)) missing.push(value);
      }
      const terms = new Set(words(page));
      const supported = words(claim.text).some((w) => w.length >= 4 && terms.has(w));
      if (!supported || missing.length) {
        lower(
          "facts",
          `${line.id}: ${claim.sourceUrl} does not support ${missing[0] ?? claim.text}. Source figures: ${values.slice(0, 12).join(", ") || "none"}.`,
        );
      }
    }
    const unexpected = numbers(line.text).find((n) => !cited.has(n));
    if (unexpected) lower("facts", `${line.id}: uncited figure ${unexpected}.`);
  }
  const shown = captions.join(" ");
  const written = script.lines.map((l) => l.text).join(" ");
  if (numbers(written).join("|") !== numbers(shown).join("|"))
    lower("facts", "Caption figures differ from the sourced narration.");
  if (
    [...pages.values()].some((page) => copiesWording(written, page) || copiesWording(shown, page))
  ) {
    lower("originality", "Rewrite the passage copied from a cited source.");
    result.originalityIn = "script";
  }
  if (pkg) {
    const copy = [pkg.title, pkg.summary, pkg.caption, ...pkg.thumbnails];
    const sources = [...pages.values()];
    if (copy.some((text) => sources.some((page) => copiesWording(text, page)))) {
      lower("originality", "Rewrite package wording copied from a cited source.");
      result.originalityIn = "script";
    }
    const supported = new Set(sources.flatMap(numbers));
    const missing = copy.flatMap(numbers).find((n) => !supported.has(n));
    if (missing) lower("facts", "Unsupported package figure " + missing + ".");
  }
  if (quality.length) lower("quality", quality.join(" "));
  if (
    history
      .slice(0, 10)
      .some(
        (previous) =>
          previous.length === order.length && previous.every((item, i) => order[i] === item),
      )
  )
    lower("sameness", "Scene order repeats a recent brand video.");
  return result;
}
