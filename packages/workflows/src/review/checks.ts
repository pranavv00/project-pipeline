import {
  copiesWording,
  copyHost,
  copyProblem,
  namedHosts,
  normalizeText,
  validateQuotes,
  withoutQuotes,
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

/**
 * The recorded pages the demo scripts cite. Like the research recordings they
 * are synthetic, on reserved .example domains, written for the demo: every
 * figure a demo script uses is on its page, and nothing here is a real notice,
 * operator or test result.
 */
export const DEMO_PAGES: Record<string, string> = {
  "https://kestrel.example/release":
    "Kestrel Labs reduced hosted rates by 50% for its coding model. We released the weights for users to run it themselves or use our servers. The rate per million tokens drops from ₹200 to ₹100. Our example team uses 40 million tokens monthly, paying ₹4,000 instead of ₹8,000. At 80 million tokens usage the bill returns to ₹8,000. Kestrel ran a coding benchmark.",
  "https://notices.example/india/app-store-listing-rules":
    "Digital Markets Office. Notice on app store listings, issued 18 December 2026. Scope: app stores with more than 50 lakh monthly users in India. Start date: Friday 1 January 2027. From that date, an app update submitted for review must include a data-sharing declaration, a form field naming each third party that receives user data and why. What counts is the date of submission for review, not the date the update goes live: an update submitted on 31 December 2026 is reviewed under the old form, even if approval comes in January. Stores must add the field to their developer consoles at least 7 days before the start date. If a developer leaves the declaration blank, the store returns the update for completion; it is not rejected outright. A store that skips the check faces a penalty of up to ₹10 lakh per listing. Questions and answers. Are closed testing tracks covered? No, they are exempt. Is the separate sideloading proposal in force? No. It is a draft, open for public comments until 15 February 2027, and nothing in it applies yet.",
  "https://akashnet.example/india/availability":
    "Akashnet availability checker, result log. PIN code 341001 (Nagaur district, Rajasthan), checked on 20 December 2026 at 10:40 IST. Status: waitlist. Installation appointments are not yet open for this PIN code; the first installation slots in the area are planned for March 2027. Nearest fibre service: none listed by the checker for this PIN code. Joining the waitlist takes a refundable deposit of ₹1,000, adjusted against the kit price once an appointment is confirmed. Kit price at launch: ₹33,000, a one-time payment covering the dish, the router and the mounting hardware. Residential plan: ₹3,000 per month with no data cap. Coverage results are updated weekly as ground stations come online.",
  "https://lab.techin24.example/tests/hindi-pin-codes":
    "Tech in 24 Lab test log. Model: Mynah Speech 1.2, released with open weights under the Apache licence; its model card lists Hindi as a supported language. Method: 12 speakers each recorded 10 fictional delivery addresses two times, once entirely in Hindi and once switching to English for the street name. Result set: 120 Hindi clips and 120 mixed clips from the same speakers. All speakers gave consent and no real addresses were used. Every address ends in a six-digit PIN code. Findings: word error rate was 8% on Hindi clips and 15% on mixed clips. The PIN code was transcribed exactly in 108 of 120 Hindi clips (90%) and in 84 of 120 mixed clips (70%). The most frequent PIN error was a repeated digit collapsed into one, for example a spoken double zero written as a single zero. Sample clip 47: reference PIN 560034, transcript 56034. A delivery app that repeats the PIN back and waits for a confirmation tap before dispatch would have caught every PIN error in this set.",
  "https://lab.techin24.example/tests/content-mapper":
    "Tech in 24 Lab test log. Tools: TypeScript 6.1 nightly build dated 18 December 2026, with the experimental Content Mapper API enabled, plus the tmpl-ts plugin version 0.4, which maps generated code back to template files. The API alone changes nothing visible; a plugin has to supply the mapping. Input: a 9-line template, card.tmpl, with a typo on line 3, user.nmae in place of user.name. Generated output: card.generated.ts, 64 lines. Without a content mapper the editor reported the error at line 41 of the generated file, which the developer never edits. With the mapper and the plugin enabled, the same error was reported at line 3, column 15 of card.tmpl, under the misspelled property. The hover message was identical in both runs. Status: the API is experimental and its flag may change before a stable release.",
};

export const offlineSources = recordedPages(DEMO_PAGES);

function numbers(text: string): string[] {
  return (
    normalizeText(text)
      .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
      .replace(/−/g, "-")
      .replace(/(\d)\s+%/g, "$1%")
      .replace(/(?<=\d),(?=\d)/g, "")
      // A hyphen after a letter or digit joins a name or a range: "GPT-6", "50-60".
      .match(/(?:(?<![\p{L}\p{N}])-)?\d+(?:\.\d+)?%?/gu) ?? []
  );
}

/** A text's words alone, without footnote markers such as [1] and with one kind of digit. */
function wording(text: string): string {
  const read = normalizeText(text)
    .replace(/\[(?:\d{1,3}|[a-z]|note \d{1,3}|citation needed)\]/gi, " ")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
  return ` ${words(read).join(" ")} `;
}

export interface Evidence {
  package?: Pick<
    VideoPackage,
    "title" | "summary" | "caption" | "description" | "tags" | "hashtags" | "thumbnails"
  >;
  script: Script;
  captions: string[];
  pages: Map<string, string>;
  quality: string[];
  order: string[];
  history: string[][];
  /** The channel's name, which published copy may carry even when it reads as a web address. */
  brandName?: string;
}

/** Conservative lexical checks supplement the independent semantic review. */
export function checkEvidence(
  answer: ReviewAnswer,
  { package: pkg, script, captions, pages, quality, order, history, brandName }: Evidence,
): ReviewAnswer {
  const result = structuredClone(answer);
  function lower(check: ReviewCheck, reason: string) {
    const previous = result.scores[check];
    result.scores[check] = {
      score: Math.min(3, previous.score),
      reason: [previous.score < 4 ? previous.reason : "", reason].filter(Boolean).join(" "),
    };
  }
  // The writer's own copy of a source proves nothing until the page itself says the same.
  const saved = new Map(
    script.sources.flatMap((s) =>
      (s.passages ?? []).map((p) => [p.id, { url: s.url, text: p.text }] as const),
    ),
  );
  const read = new Map([...pages].map(([url, page]) => [url, wording(page)]));
  const onPage = (url: string, text: string) => read.get(url)?.includes(wording(text)) ?? false;
  for (const quote of script.quotes ?? []) {
    const source = saved.get(quote.passageId);
    if (!source || !onPage(source.url, quote.text))
      lower("facts", `The quote "${quote.text}" is not on the page it cites.`);
  }
  if (script.quotes?.length) for (const problem of validateQuotes(script)) lower("facts", problem);
  for (const line of script.lines) {
    for (const id of new Set(line.claims.flatMap((c) => c.passageId ?? []))) {
      const source = saved.get(id);
      if (!source || !onPage(source.url, source.text))
        lower("facts", `${line.id}: the passage ${id} is not on the page it cites.`);
    }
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
  // A checked quotation is meant to match its source, but only where its marks show it is one.
  const unquoted = (text: string) => withoutQuotes(text, script.quotes);
  const shown = captions.join(" ");
  const written = script.lines.map((l) => l.text).join(" ");
  if (numbers(written).join("|") !== numbers(shown).join("|"))
    lower("facts", "Caption figures differ from the sourced narration.");
  if (
    [...pages.values()].some(
      (page) => copiesWording(unquoted(written), page) || copiesWording(unquoted(shown), page),
    )
  ) {
    lower("originality", "Rewrite the passage copied from a cited source.");
    result.originalityIn = "script";
  }
  if (pkg) {
    // The credits under a description are the sources' own titles and links, not our copy.
    const description = pkg.description
      .split("\n")
      .filter(
        (line) =>
          !script.sources.some((s) => line.includes(s.url)) &&
          !script.chapters?.some((c) => /^[\d:]+ /.test(line) && line.endsWith(" " + c.title)),
      )
      .join("\n");
    const copy = [
      pkg.title,
      pkg.summary,
      pkg.caption,
      description,
      ...pkg.tags,
      ...pkg.hashtags,
      ...pkg.thumbnails,
    ];
    const sources = [...pages.values()];
    if (copy.some((text) => sources.some((page) => copiesWording(text, page)))) {
      lower("originality", "Rewrite package wording copied from a cited source.");
      result.originalityIn = "script";
    }
    const supported = new Set(sources.flatMap(numbers));
    const missing = copy.flatMap(numbers).find((n) => !supported.has(n));
    if (missing) lower("facts", "Unsupported package figure " + missing + ".");
    // Everything published, credit lines included. Only the cited links themselves may stand.
    const urls = script.sources.map((s) => s.url).sort((a, b) => b.length - a.length);
    const published = [
      pkg.title,
      pkg.caption,
      urls.reduce((text, url) => text.replaceAll(url, " "), pkg.description),
      ...pkg.tags,
      ...pkg.thumbnails,
    ];
    // What the video itself says may be named too, as the packager was told.
    const said = [...script.lines.map((l) => l.text), ...captions, brandName ?? ""];
    const hosts = [...urls.map(copyHost), ...namedHosts(said.join("\n"))];
    const unsafe = published.map((text) => copyProblem(text, hosts)).find(Boolean);
    if (unsafe) lower("policy", "Published copy: " + unsafe);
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

/** The first number shown on screen, in a caption or in the package that the speaker never said, or null. */
export function unspokenNumber(spoken: string, shown: readonly string[]): string | null {
  const allowed = new Set(numbers(spoken));
  return shown.flatMap(numbers).find((n) => !allowed.has(n)) ?? null;
}

/** Lower quality for machine-found problems in a filmed video's review, as checkEvidence does for a generated one. */
export function checkFootageEvidence(
  answer: ReviewAnswer,
  quality: readonly string[],
): ReviewAnswer {
  if (!quality.length) return structuredClone(answer);
  const result = structuredClone(answer);
  const previous = result.scores.quality;
  result.scores.quality = {
    score: Math.min(3, previous.score),
    reason: [previous.score < 4 ? previous.reason : "", quality.join(" ")]
      .filter(Boolean)
      .join(" "),
  };
  return result;
}
