import { CRAFT_RULES } from "../craft/registry";
import {
  LOOKS,
  type CaptionGroup,
  type CaptionRules,
  type CaptionTrack,
  type CutMs,
  type EditPlanInput,
  type Transcript,
} from "../footage";

const { minDurationMs, maxCharsPerSecond } = CRAFT_RULES.caption_read_time.threshold;

function requiredMs(length: number) {
  return Math.max(minDurationMs, Math.ceil((length / maxCharsPerSecond) * 1000));
}

interface Phrase {
  last: number;
  start: number;
  end: number;
  shortfall: number;
}

// Work backwards. Each suffix can start as late as its first spoken word,
// leaving the previous phrase the most reading time possible. If even that
// fails, retain every word and let the checker report the remaining shortfall.
function readableGroups(
  { words, gaps, cutDurationMs }: Transcript,
  { minWords, maxWords, maxChars }: CaptionRules,
  supplied: CaptionGroup[],
) {
  const suffix = new Map<number, Phrase>();
  for (let first = words.length - 1; first >= 0; first--) {
    const onset = words[first]!.cutStartMs;
    const earliest = Math.max(
      onset - 200,
      words[first - 1]?.cutEndMs ?? 0,
      ...gaps.filter((g) => g.cutEndMs <= onset).map((g) => g.cutEndMs),
    );
    let chars = 0;
    for (let last = first; last < Math.min(first + maxWords, words.length); last++) {
      const word = words[last]!;
      chars += word.roman.length + (last === first ? 0 : 1);
      // Keep an overlong word intact so the checker can flag it without
      // abandoning the repair of every other phrase.
      if (
        (chars > maxChars && last > first) ||
        gaps.some((g) => g.cutStartMs < word.cutEndMs && g.cutEndMs > onset)
      )
        break;
      const tail = suffix.get(last + 1);
      if (!tail && last + 1 < words.length) continue;
      const end = Math.min(
        tail?.start ?? cutDurationMs,
        ...gaps.filter((g) => g.cutStartMs >= word.cutEndMs).map((g) => g.cutStartMs),
      );
      const latest = end - requiredMs(chars);
      const start = Math.max(earliest, Math.min(onset, latest));
      // A group under the look's minimum fails outright, so any reading shortfall beats it.
      const stub = last - first + 1 < minWords ? 1e6 : 0;
      const shortfall = (tail?.shortfall ?? 0) + stub + Math.max(0, start - latest);
      const best = suffix.get(first);
      if (
        best &&
        (shortfall > best.shortfall || (shortfall === best.shortfall && start < best.start))
      )
        continue;
      suffix.set(first, { last, start, end, shortfall });
    }
  }
  if (!suffix.has(0)) return supplied;
  const groups: CaptionGroup[] = [];
  for (let first = 0; first < words.length;) {
    const { last, start, end } = suffix.get(first)!;
    groups.push({
      words: { first, last },
      startMs: start as CutMs,
      endMs: end as CutMs,
      keyWords: [],
    });
    first = last + 1;
  }
  return groups;
}

/** Repair short phrases and fill missing emphasis from spoken beats without moving word times. */
export function readableCaptions({
  captions,
  transcript,
  analysis,
  look,
}: EditPlanInput): CaptionTrack {
  const { words, gaps } = transcript;
  const supplied = captions.groups;
  const tooFast = supplied.some((g) => {
    const text = words
      .slice(g.words.first, g.words.last + 1)
      .map((w) => w.roman)
      .join(" ");
    return g.endMs - g.startMs < requiredMs(text.length);
  });
  const groups = tooFast ? readableGroups(transcript, LOOKS[look.id].captions, supplied) : supplied;
  const { min, max } = CRAFT_RULES.key_word_count.threshold;
  const selected = supplied.flatMap((g) => g.keyWords);
  if (groups === supplied && selected.length >= min && selected.length <= max) return captions;
  const keys = new Set(selected.slice(0, max));
  const candidates = analysis.beats.flatMap((b) => (b.emphasis === null ? [] : [b.emphasis]));
  const fallback = words
    .map((_, i) => i)
    .sort((a, b) => words[b]!.roman.length - words[a]!.roman.length);
  const count = Math.min(max, Math.max(min, candidates.length));
  // Spread the strongest words across the reel, not just its first four beats.
  const spaced = Array.from(
    { length: count },
    (_, i) => candidates[Math.round((i * (candidates.length - 1)) / (count - 1))],
  );
  for (const i of [...spaced, ...candidates, ...fallback]) {
    if (keys.size >= count) break;
    if (i === undefined) continue;
    const group = groups.find((g) => g.words.first <= i && g.words.last >= i);
    if (!group || gaps.some((g) => g.cutStartMs < group.endMs && g.cutEndMs > group.startMs))
      continue;
    if ([...keys].some((k) => k >= group.words.first && k <= group.words.last)) continue;
    keys.add(i);
  }
  return {
    mode: captions.mode,
    groups: groups.map((g) => ({
      ...g,
      keyWords: [...keys].filter((i) => i >= g.words.first && i <= g.words.last),
    })),
  };
}
