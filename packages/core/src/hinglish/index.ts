import { lookup, normalizeRun } from "./dictionary";
import { transliterate } from "./rules";

const variants = new Map([
  ["nahin", "nahi"],
  ["nhi", "nahi"],
  ["he", "hai"],
  ["hein", "hain"],
  ["kyaa", "kya"],
  ["me", "mein"],
  ["hu", "hoon"],
  ["hun", "hoon"],
  ["bohot", "bahut"],
  ["kyonki", "kyunki"],
  ["toh", "to"],
  ["krte", "karte"],
  ["krna", "karna"],
]);

/** Correct one Roman Hindi word using the caption table, leaving unknown words intact. */
export function canonicalHinglish(word: string): string {
  return variants.get(word) ?? word;
}

function convertRun(run: string): string {
  const word = normalizeRun(run);
  if (!/[\u0900-\u097f]/u.test(word)) return run;
  const hit = lookup(word);
  if (hit !== undefined) return hit;
  return word.includes("-") ? word.split("-").map(convertRun).join("-") : transliterate(word);
}

// Keep hyphenated loanwords together, excluding danda punctuation and digits.
const devanagari =
  /[\u0900-\u0963\u0970-\u097f\u200c\u200d]+(?:-[\u0900-\u0963\u0970-\u097f\u200c\u200d]+)*/gu;

/** Romanise Hindi caption text while preserving Latin words, spacing and symbols. */
export function romanise(text: string): string {
  return text
    .replace(devanagari, convertRun)
    .replace(/[।॥]/gu, ".")
    .replace(/[०-९]/gu, (c) => String(c.charCodeAt(0) - 0x966));
}
