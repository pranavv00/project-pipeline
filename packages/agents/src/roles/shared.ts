import { words, type SourceItem } from "@studio/core";
import type { Brand } from "@studio/db";
import { renderNotes, type BrainNote } from "../brain/brain";
import { dataBlock } from "../runner/prompt";

/** Generated notes can contain source text even when read back from an older brain. */
export function roleNotes(notes: readonly BrainNote[]): string {
  const generated = (note: BrainNote) => /\/(lessons|topics-covered)$/.test(note.id);
  return [
    renderNotes(notes.filter((note) => !generated(note))),
    ...notes.filter(generated).map((note) => dataBlock(note.id, note.body)),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A source item for a prompt. Everything in it came from the web, so all of it is data. */
export function describeItem(item: SourceItem): string {
  const stats = Object.entries(item.stats ?? {})
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");
  const lines = [
    `title: ${item.title}`,
    item.summary ? `summary: ${item.summary}` : undefined,
    item.author ? `author: ${item.author}` : undefined,
    item.publishedAt ? `published: ${item.publishedAt}` : undefined,
    item.durationSec !== undefined ? `duration: ${Math.round(item.durationSec)} s` : undefined,
    stats ? `stats: ${stats}` : undefined,
    `url: ${item.url}`,
  ].filter(Boolean);
  return dataBlock(`${item.source} item`, lines.join("\n"));
}

/** What every role needs to know about the brand. Written by the operator, so not data. */
export function describeBrand(brand: Brand): string {
  const p = brand.profile;
  return [
    `Brand: ${brand.name} (${brand.slug}), in ${brand.language}.`,
    `Niche: ${p.niche}`,
    `Audience: ${p.audience}`,
    `Tone: ${p.tone}`,
    `Banned topics: ${p.bannedTopics.join("; ") || "none"}`,
  ].join("\n");
}

const FILLER = new Set([
  "and",
  "or",
  "the",
  "a",
  "an",
  "of",
  "about",
  "for",
  "on",
  "in",
  "to",
  "with",
  "named",
  "any",
]);

/** Content words, with a plural "s" dropped so "elections" and "election" agree. */
function stems(text: string): string[] {
  return words(text)
    .filter((w) => !FILLER.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
}

// Apply the same vocabulary to the operator's free text and the candidate.
// Keep this separate from overlap(), where broad aliases would conflate unrelated stories.
const topicAliases = new Map(
  [
    "crypto cryptocurrency cryptocurrencies bitcoin btc ethereum ether eth altcoin",
    "prediction predict predicted predicting forecast forecasted forecasting projection outlook",
    "leak leaked leaking disclosure disclosed",
    "unverified unconfirmed alleged rumour rumor",
    "people person individual founder executive celebrity politician",
  ].flatMap((group) => {
    const terms = stems(group);
    return terms.map((term) => [term, terms[0]!] as const);
  }),
);

function topicTerms(text: string) {
  return new Set(stems(text).map((term) => topicAliases.get(term) ?? term));
}

/**
 * Reject on two distinct concepts, or one for a single-term ban. Broad aliases
 * intentionally overmatch (even a debunked forecast counts). This lexical floor
 * cannot recognize arbitrary paraphrases or translations outside its vocabulary.
 */
export function matchBannedTopic(
  texts: readonly (string | undefined)[],
  bannedTopics: readonly string[],
): string | undefined {
  const have = topicTerms(texts.filter(Boolean).join("\n"));
  return bannedTopics.find((topic) => {
    const need = [...topicTerms(topic)];
    const hits = need.filter((w) => have.has(w)).length;
    return need.length > 0 && hits >= Math.min(2, need.length);
  });
}

/** Share of `a`'s content words that also appear in `b`. */
export function overlap(a: string, b: string): number {
  const x = new Set(stems(a));
  if (x.size === 0) return 0;
  const y = new Set(stems(b));
  return [...x].filter((w) => y.has(w)).length / x.size;
}

/** Runs `fn` over the items with at most `limit` in flight, keeping order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
