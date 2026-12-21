/** Small text measures shared by the analyst check and the reviewer. */

/**
 * One spelling for text that looks the same: compatibility-normalised, with
 * invisible format characters such as zero-width spaces removed, so neither
 * can split or disguise a word.
 */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "");
}

/** Lowercased words with punctuation dropped. Keeps Devanagari and other letters. */
export function words(text: string): string[] {
  return (
    normalizeText(text)
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

/**
 * The longest run of consecutive words that appears in both texts.
 * A long run means one text copied the other's wording.
 */
export function longestSharedRun(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.length === 0 || y.length === 0) return 0;
  // Classic longest-common-substring over words, one row at a time.
  let previous = new Array<number>(y.length + 1).fill(0);
  let best = 0;
  for (let i = 1; i <= x.length; i++) {
    const current = new Array<number>(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      if (x[i - 1] === y[j - 1]) {
        const run = (previous[j - 1] ?? 0) + 1;
        current[j] = run;
        if (run > best) best = run;
      }
    }
    previous = current;
  }
  return best;
}

/** A run this long or longer counts as copied wording. Titles and names fall under it. */
export const COPIED_RUN_WORDS = 8;

export function copiesWording(ours: string, theirs: string): boolean {
  return longestSharedRun(ours, theirs) >= COPIED_RUN_WORDS;
}

const compactLabel = (text: string) =>
  normalizeText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** True for a tag or hashtag that is only the channel's name, so "#TechIn24" is a label and not a claim about 24. */
export function isOwnLabel(label: string, brandName: string | undefined): boolean {
  return brandName !== undefined && compactLabel(label) === compactLabel(brandName);
}
