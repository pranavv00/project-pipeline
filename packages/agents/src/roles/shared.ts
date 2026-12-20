import { words, type SourceItem } from "@studio/core";
import type { Brand } from "@studio/db";
import { dataBlock } from "../runner/prompt";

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

/**
 * The banned topic the text touches, if any. A topic phrase matches when the
 * text holds two of its content words, or its only one. Tuned to catch the
 * obvious cases; the sensitive-topic check covers the rest.
 */
export function matchBannedTopic(
  texts: readonly (string | undefined)[],
  bannedTopics: readonly string[],
): string | undefined {
  const have = new Set(stems(texts.filter(Boolean).join("\n")));
  return bannedTopics.find((topic) => {
    const need = [...new Set(stems(topic))];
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
