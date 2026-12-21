import type { Beat, EditPlan } from "@studio/core";

/**
 * Paginate long beats on word boundaries as in collage.py. Keep each planned
 * card intact and leave pages without planned emphasis as paper strips.
 */
export function pages(plan: EditPlan) {
  const words = plan.transcript.words;
  const result: Beat[] = [];
  for (const beat of plan.beats) {
    const { first, last } = beat.words;
    const start = words[first]!.cutStartMs - 100;
    const end = words[last + 1]?.cutStartMs ?? plan.cut.cutDurationMs;
    const count = Math.ceil((end - start) / 3400);
    if (count <= 1) {
      result.push(beat);
      continue;
    }
    const cards = plan.cutaways.filter((c) => c.beat === beat.id);
    const breaks = [first];
    for (let i = first + 1; i <= last; i++) {
      const at = words[i]!.cutStartMs;
      if (end - at < 1500) break;
      if (
        at < start + ((end - start) * breaks.length) / count ||
        at - words[breaks.at(-1)!]!.cutStartMs < 1500
      )
        continue;
      if (cards.some((c) => c.startMs < at && at - 100 < c.endMs)) continue;
      if (beat.numbers.some((n) => n.words.first < i && n.words.last >= i)) continue;
      breaks.push(i);
    }
    for (const [j, from] of breaks.entries()) {
      const to = (breaks[j + 1] ?? last + 1) - 1;
      const contains = (i: number) => from <= i && i <= to;
      result.push({
        ...beat,
        words: { first: from, last: to },
        emphasis: beat.emphasis !== null && contains(beat.emphasis) ? beat.emphasis : null,
        numbers: beat.numbers.filter((n) => contains(n.words.first)),
        concepts: beat.concepts.filter((c) => contains(c.word)),
        kinds: to === last ? beat.kinds : beat.kinds.filter((k) => k !== "question"),
      });
    }
  }
  return result;
}
