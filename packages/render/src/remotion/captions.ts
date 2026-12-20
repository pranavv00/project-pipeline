import type { CaptionToken, VoicedLine } from "@studio/core";

/**
 * Pure caption timing, shared by the caption layer and kinetic_captions.
 * Everything is a function of a time in milliseconds.
 */

/** Tokens grouped into what is on screen at once, never across a line break. */
export function pages(lines: VoicedLine[], size: number): CaptionToken[][] {
  const out: CaptionToken[][] = [];
  for (const line of lines) {
    for (let i = 0; i < line.captions.length; i += size) out.push(line.captions.slice(i, i + size));
  }
  return out;
}

/** Captions stay up this long after a line ends, unless the next line starts first. */
const HOLD_MS = 300;

/** The page on screen at `ms`, and the index of the token being spoken in it (-1 before the first). */
export function pageAt(
  lines: VoicedLine[],
  size: number,
  ms: number,
): { page: CaptionToken[]; current: number } | null {
  const line = lines.find((l, i) => {
    const nextStart = lines[i + 1]?.startMs ?? Infinity;
    return ms >= l.startMs && ms < Math.min(l.endMs + HOLD_MS, nextStart);
  });
  if (!line || line.captions.length === 0) return null;
  const linePages = pages([line], size);
  let found = linePages[0]!;
  for (const page of linePages) if (page[0]!.startMs <= ms) found = page;
  let current = -1;
  found.forEach((token, i) => {
    if (token.startMs <= ms) current = i;
  });
  return { page: found, current };
}

/**
 * Maps the words of laid-out lines back to the tokens they came from. A token
 * like "₹1,000 crore" is two words on screen and one token; a word broken
 * across lines stays with its token. Works by counting non-space characters.
 */
export function wordTokens(
  lines: string[],
  tokens: string[],
): Array<Array<{ word: string; token: number }>> {
  const ends: number[] = [];
  let total = 0;
  for (const t of tokens) {
    total += t.replace(/\s+/g, "").length;
    ends.push(total);
  }
  let seen = 0;
  return lines.map((line) =>
    line
      .split(" ")
      .filter(Boolean)
      .map((word) => {
        const token = Math.max(
          0,
          ends.findIndex((end) => end > seen),
        );
        seen += word.length;
        return { word, token };
      }),
  );
}

/** Strips punctuation so "AI," matches a highlight of "ai". */
export function normalizeWord(word: string): string {
  return word
    .toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{N}\p{M}₹%.]/gu, "")
    .replace(/\.$/, "");
}
