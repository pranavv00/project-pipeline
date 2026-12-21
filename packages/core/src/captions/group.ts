import { CRAFT_RULES } from "../craft/registry";
import { CaptionTrack, type GroupCaptions, type Transcript, type WordSpan } from "../footage";

const sentenceEnd = /[.?!।]["'”)]*$/u;

/** Keep gaps and natural speech boundaries out of a single phrase. */
export function phraseBoundary(t: Transcript, index: number) {
  const left = t.words[index - 1]!,
    right = t.words[index]!;
  return (
    sentenceEnd.test(left.roman) ||
    right.cutStartMs - left.cutEndMs >= 450 ||
    t.gaps.some((g) => g.cutStartMs >= left.cutEndMs && g.cutEndMs <= right.cutStartMs)
  );
}

function linked(left: string, right: string) {
  const a = left.toLowerCase(),
    b = right.toLowerCase().replace(/[.,?!]+$/u, "");
  return (
    (a === "ke" &&
      /^(baare|liye|saath|paas|baad|pehle|bina|andar|upar|neeche|beech|khilaaf|through)$/u.test(
        b,
      )) ||
    (a === "baare" && b === "mein") ||
    /^(se|ko|mein|par|tak|ne|ka|ki)$/u.test(b)
  );
}

// Solve from the end so a full group cannot strand a fast one-word tail.
const { openingPadMs } = CRAFT_RULES.first_frame_designed.threshold;

// Prefer intact postpositions, then minimum size, then readable dwell time.
/** Choose readable, disjoint phrases within the look’s word and character limits. */
export const groupCaptions: GroupCaptions = (t, rules) => {
  const { mode, maxChars, maxWords, minWords, leadMs } = rules;
  if (mode === "typography") return { mode, groups: [] };
  const { words } = t;
  const cost: number[] = [];
  const ends: number[] = [];
  cost[words.length] = 0;
  for (let first = words.length - 1; first >= 0; first--) {
    let length = 0;
    cost[first] = Infinity;
    for (let last = first; last < Math.min(words.length, first + maxWords); last++) {
      if (last > first && phraseBoundary(t, last)) break;
      const word = words[last]!;
      length += word.roman.length + (last === first ? 0 : 1);
      if (length > maxChars && last > first) break;
      const next = words[last + 1];
      const count = last - first + 1;
      const duration = (next?.cutStartMs ?? t.cutDurationMs) - words[first]!.cutStartMs;
      const shortfall = Math.max(0, 450 + 180 * count - duration);
      const split = next && linked(word.roman, next.roman);
      const score =
        cost[last + 1]! +
        (split ? 10000 : 0) +
        (count < minWords ? 100 : 0) +
        shortfall / 100 +
        (word.roman.endsWith(",") ? 0.5 : 1);
      if (score <= cost[first]!) {
        cost[first] = score;
        ends[first] = last;
      }
    }
  }
  const spans: WordSpan[] = [];
  for (let first = 0; first < words.length; first = ends[first]! + 1)
    spans.push({ first, last: ends[first]! });
  const starts = spans.map(({ first }) => {
    const onset = words[first]!.cutStartMs;
    return Math.max(
      first === 0 && onset < openingPadMs ? 0 : onset - leadMs,
      words[first - 1]?.cutEndMs ?? 0,
      ...t.gaps.filter((g) => g.cutEndMs <= onset).map((g) => g.cutEndMs),
    );
  });
  return CaptionTrack.parse({
    mode,
    groups: spans.map((span, i) => {
      const end = words[span.last]!.cutEndMs;
      return {
        words: span,
        startMs: starts[i],
        endMs: Math.min(
          starts[i + 1] ?? t.cutDurationMs,
          ...t.gaps.filter((g) => g.cutStartMs >= end).map((g) => g.cutStartMs),
        ),
      };
    }),
  });
};
