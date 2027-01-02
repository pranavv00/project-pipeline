/** Small text measures shared by the analyst check and the reviewer. */

/**
 * One spelling for text that looks the same: compatibility-normalised, with
 * invisible format characters such as zero-width spaces removed, so neither
 * can split or disguise a word.
 */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "");
}

/**
 * Terminal escape sequences, removed whole so no payload is left behind: CSI
 * (`ESC [ ... final`), the string commands OSC, DCS, SOS, PM and APC up to
 * their BEL or ST (`ESC` then backslash) terminator, and any other two-byte escape.
 */
const ESCAPE_SEQUENCE =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /\x1b\[[0-?]*[ -/]*[@-~]?|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -~]?/g;

/**
 * C0 controls other than tab and newline, DEL, C1 controls, and the bidi
 * marks, embeddings, overrides and isolates that can reorder what a reader
 * sees. Zero-width joiners stay: Devanagari and emoji need them.
 */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Whether text holds a character `outsideText` would remove, tab and newline aside. */
export function hasControlCharacters(text: string): boolean {
  CONTROL.lastIndex = 0;
  return CONTROL.test(text);
}

/**
 * Text fetched from outside with everything removed that could drive a
 * terminal or disguise what a reader sees, cut to at most `max` characters.
 */
export function outsideText(text: string, max: number): string {
  const clean = text.replace(ESCAPE_SEQUENCE, "").replace(CONTROL, "");
  // Never leave half of a surrogate pair at the cut.
  return clean.length > max ? clean.slice(0, max).replace(/[\ud800-\udbff]$/, "") : clean;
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
