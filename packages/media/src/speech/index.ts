import type { Language, SpokenWord, CaptionToken } from "@studio/core";
import { expandNumber } from "./numbers";

const number =
  /(?<sign>[-−])?(?:(?<currency>₹|Rs\.?|\$)\s*)?(?<amount>\d+(?:,\d+)*(?:\.\d+)?)(?::(?<minutes>[0-5]\d)(?:\s*(?<meridiem>am|pm)\b)?|(?:\s*[-–—]\s*(?:₹|Rs\.?|\$)?\s*(?<upper>\d+(?:,\d+)*(?:\.\d+)?))?(?:\s*(?<suffix>%|(?:lakh|crore|million|billion|लाख|करोड़|GB|MB|TB|ms|km|kg|st|nd|rd|th)(?![\p{L}\p{M}])))?)/giu;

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
) {
  const dictionary = new Map(
    Object.entries(pronunciation).map(([key, value]) => [key.toLowerCase(), value.trim()]),
  );
  const tokens: SpeechToken[] = [];
  const digits = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
  function add(shown: string, spoken: string, highlight: boolean) {
    const words = spoken
      .trim()
      .replace(/[\p{L}\p{M}\p{N}_]+/gu, (word) => dictionary.get(word.toLowerCase()) || word)
      .split(/\s+/);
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
      match.groups!.sign === "-" && start > cursor && /[\p{L}\p{M}]/u.test(text[start - 1]!);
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
