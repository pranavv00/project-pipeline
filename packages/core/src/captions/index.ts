import type { Language } from "../brand";
import { Transcript } from "../footage";
import { canonicalHinglish, romanise } from "../hinglish";

export * from "./coverage";
export * from "./group";
export * from "./subtitles";

/** Preserve the English pronoun even in lowercase caption styles. */
export function captionCase(text: string, lowercase = false): string {
  const shown = lowercase ? text.toLocaleLowerCase("en-IN") : text;
  return shown.replace(/^([“"'(‘]*)i(?=[.,!?;:)"’”']*$)/u, "$1I");
}

/** Render a recognised or corrected word without changing English pronouns like he and me. */
export function captionSpelling(text: string, language: Language) {
  const roman = romanise(text);
  if (text !== roman) return roman;
  const shown = captionCase(roman);
  if (language === "en" || (language === "hinglish" && shown !== roman)) return shown;
  return roman.replace(/^[a-z]+/u, (word) =>
    language === "hinglish" && (word === "he" || word === "me") ? word : canonicalHinglish(word),
  );
}

/** Replace display words while retaining the original evidence and both clocks. */
export function correctTranscript(
  transcript: Transcript,
  corrections: readonly string[],
): Transcript {
  if (
    corrections.length !== transcript.words.length ||
    corrections.some((s) => !/^\S+$/u.test(s.trim()))
  )
    throw new Error(
      "Supply exactly one correction per transcript word without changing the word count",
    );
  return Transcript.parse({
    ...transcript,
    words: transcript.words.map((word, i) => {
      const text = corrections[i]!.trim();
      if (text === word.roman || text === word.heard) return word;
      return { ...word, roman: captionSpelling(text, transcript.language), corrected: true };
    }),
  });
}
