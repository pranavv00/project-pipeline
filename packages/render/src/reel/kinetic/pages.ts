import type { Beat, EditPlan } from "@studio/core";

/** Words drawn on one line, stretched together to the full column. */
export interface Row {
  words: { index: number; text: string }[];
  /** The line that carries the sentence, set in an inverted block. */
  key: boolean;
}

/** One poster: up to four rows of the words being spoken, beside the speaker. */
export interface Page {
  beat: Beat;
  rows: Row[];
  startMs: number;
  endMs: number;
  layout: "top" | "sandwich" | "bottom" | "slit";
}

const MAX_ROWS = 4;
/** Rows shorter than this stretch into bars nobody can read, so short words share one. */
const MIN_CHARS = 5;
const MAX_CHARS = 13;
/** A poster never opens on a cut-down picture of the speaker inside the protected opening. */
const SLIT_FROM_MS = 3000;
const LEAD_MS = 60;

const shown = (roman: string) =>
  roman.replace(/^[("'“]+|[.,;:!"'”)]+$/gu, "").toLocaleUpperCase("en-IN") || roman;

function rowsOf(plan: EditPlan, beat: Beat): Row[] {
  const rows: Row[] = [];
  const number = beat.numbers[0]?.words;
  const inNumber = (i: number) => number !== undefined && i >= number.first && i <= number.last;
  const isKey = (i: number) => (number ? inNumber(i) : i === beat.emphasis);
  for (let i = beat.words.first; i <= beat.words.last; i++) {
    const word = { index: i, text: shown(plan.transcript.words[i]!.roman) };
    const row = rows.at(-1);
    const length = row ? row.words.reduce((n, w) => n + w.text.length + 1, 0) : 0;
    const joins =
      row &&
      row.key === isKey(i) &&
      (row.key || length - 1 < MIN_CHARS) &&
      length + word.text.length <= MAX_CHARS;
    if (joins) row.words.push(word);
    else rows.push({ words: [word], key: isKey(i) });
  }
  // A short leftover such as "HAI" reads better on the end of the line before it.
  const last = rows.at(-1)!;
  const before = rows.at(-2);
  const size = (r: Row) => r.words.reduce((n, w) => n + w.text.length + 1, -1);
  if (before && !last.key && !before.key && size(last) < 4 && size(before) + size(last) < 16) {
    before.words.push(...last.words);
    rows.pop();
  }
  return rows;
}

/** Splits the speech into posters. The same plan always gives the same pages. */
export function kineticPages(plan: EditPlan): Page[] {
  const { words } = plan.transcript;
  const pages: Page[] = [];
  for (const beat of plan.beats) {
    const rows = rowsOf(plan, beat);
    const count = Math.ceil(rows.length / MAX_ROWS);
    for (let p = 0; p < count; p++) {
      const part = rows.slice(
        Math.round((p * rows.length) / count),
        Math.round(((p + 1) * rows.length) / count),
      );
      const onset = words[part[0]!.words[0]!.index]!.cutStartMs;
      const startMs = pages.length ? Math.max(0, onset - LEAD_MS) : 0;
      const figure = beat.numbers.length > 0 && part.some((r) => r.key);
      pages.push({
        beat,
        rows: part,
        startMs,
        endMs: plan.cut.cutDurationMs,
        layout:
          figure && startMs >= SLIT_FROM_MS
            ? "slit"
            : (["top", "bottom", "sandwich"] as const)[pages.length % 3]!,
      });
    }
  }
  pages.forEach((page, i) => (page.endMs = pages[i + 1]?.startMs ?? page.endMs));
  return pages;
}
