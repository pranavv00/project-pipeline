import type { Language, SpokenWord, CaptionToken } from "@studio/core";
import { expandNumber } from "./numbers";

// Match structured forms before a decimal or range can consume their prefix.
const date = /(?<date>\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?!\d)/;
const version = /(?<version>\d+(?:\.\d+){2,})/;
const phone = /(?<phone>(?:\+91[ -]?)?\d{5}[ -]\d{5}|\+91[ -]?\d{10})(?!\d)/;
// A short reference needs a label to distinguish it from an ordinary count.
const identifier =
  /(?<=(?:\bID|\bOTP|\bPIN|\baccount|\bticket|\border|\bref|ओटीपी|पिन)[:# ]{1,3})(?<identifier>\d{4,})(?!\d|[,.]\d)/;
const clock =
  /(?<hour>[01]?\d|2[0-3]):(?<minutes>[0-5]\d)(?::(?<seconds>[0-5]\d))?(?:\s*(?<meridiem>am|pm)\b)?/;
const lower =
  /(?<sign>[-−])?(?:(?<currency>₹|(?<![\p{L}\p{M}])Rs\.?|\$)\s*(?<innerSign>[-−])?)?(?<amount>\d+(?:,\d+)*(?:\.\d+)?)/u;
const fraction = /(?:\s+(?<numerator>\d+))?\/(?<denominator>\d+)/;
const range =
  /\s*[-–—]\s*(?:(?<upperCurrency>₹|(?<![\p{L}\p{M}])Rs\.?|\$)\s*)?(?<upperSign>[-−])?(?<upper>\d+(?:,\d+)*(?:\.\d+)?)/u;
const suffix =
  /(?:\s*(?<suffix>%|(?:lakh\s+crore|लाख\s+करोड़|lakh|crore|million|billion|लाख|करोड़|GHz|MHz|Hz|GB|MB|TB|ms|km|kg|st|nd|rd|th|वाँ|वां|वीं|वें|(?<=\d)[लरथ][ाीे])(?![\p{L}\p{M}])))?/u;
const quantity = lower.source + "(?:" + fraction.source + "|" + range.source + ")?" + suffix.source;
const number = new RegExp(
  [date.source, version.source, phone.source, identifier.source, clock.source, quantity].join("|"),
  "giu",
);

export interface SpeechToken {
  text: string;
  highlight: boolean;
  words: string[];
}

/** Keep source spelling for display and a separate list of words for the synthesizer. */
export function prepareSpeech(
  text: string,
  language: Language,
  pronunciation: Record<string, string> = {},
  supportsPhonemes = false,
) {
  const dictionary = new Map(
    Object.entries(pronunciation).map(([key, value]) => [key.toLowerCase(), value.trim()]),
  );
  // Prefer the longest literal entry, keeping punctuation inside names like Next.js.
  const keys = [...dictionary.keys()]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const names = keys.length
    ? new RegExp(
        "(?<![\\p{L}\\p{M}\\p{N}_])(?:" + keys.join("|") + ")(?![\\p{L}\\p{M}\\p{N}_])",
        "giu",
      )
    : undefined;
  const tokens: SpeechToken[] = [];
  const digits = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
  function add(shown: string, spoken: string, highlight: boolean) {
    const voiced = names
      ? spoken.replace(names, (word) => {
          const value = dictionary.get(word.toLowerCase()) || word;
          // "LYBE nits /lˈaɪbnɪts/" supplies both forms. Bare IPA falls back to the name.
          const entry = /^(?:(.*?)\s+)?\/([^/\s]+)\/$/u.exec(value);
          if (!entry) return value;
          return supportsPhonemes ? `[${word}](/${entry[2]}/)` : entry[1] || word;
        })
      : spoken;
    const words = voiced.trim().split(/\s+/);
    tokens.push({ text: shown, words, highlight });
  }
  function plain(chunk: string) {
    for (const part of chunk.match(/\S+/g) ?? []) add(part, part, false);
  }
  let cursor = 0;
  for (const match of digits.matchAll(number)) {
    let start = match.index;
    let end = start + match[0].length;
    while (start > cursor && /[("'“‘]/.test(text[start - 1]!)) start--;
    while (end < text.length && /[.,;:!?।)”’"']/.test(text[end]!)) end++;

    const model =
      match.groups!.sign === "-" &&
      !match.groups!.currency &&
      start > cursor &&
      /[\p{L}\p{M}]/u.test(text[start - 1]!);
    if (model) {
      while (start > cursor && /[\p{L}\p{M}]/u.test(text[start - 1]!)) start--;
      match.groups!.sign = "";
    }
    const spoken =
      text.slice(start, match.index) +
      (model ? " " : "") +
      expandNumber(match.groups!, language) +
      text.slice(match.index + match[0].length, end);
    plain(text.slice(cursor, start));
    add(text.slice(start, end), spoken, true);
    cursor = end;
  }
  plain(text.slice(cursor));
  if (!tokens.length) throw new Error("Cannot voice a blank line");
  return { tokens, spokenText: tokens.flatMap((token) => token.words).join(" ") };
}

/** Span each caption from its first to last spoken word on the track timeline. */
export function timeCaptions(tokens: SpeechToken[], words: SpokenWord[]): CaptionToken[] {
  let index = 0;
  return tokens.map((token) => {
    const first = words[index];
    index += token.words.length;
    const last = words[index - 1];
    if (!first || !last) throw new Error("Missing word timings for " + token.text);
    return {
      text: token.text,
      highlight: token.highlight,
      startMs: first.startMs,
      endMs: last.endMs,
    };
  });
}

/** Remove Kokoro pronunciation directives before matching words to a transcript. */
export function withoutPhones(text: string) {
  return text.replace(/\[([^\]]+)\]\(\/[^/\s]+\/\)/gu, "$1");
}
