import type {
  BeatKind,
  CameraMove,
  Cutaway,
  CutMs,
  EditPlanInput,
  Graphic,
  Hook,
  PlanDecision,
} from "../footage";
import { LOOKS } from "../footage";

const graphics: Partial<Record<BeatKind, Graphic>> = {
  question: "question",
  number: "stat",
  compare: "compare",
  list: "tiles",
  process: "flow",
  verdict_no: "stamp",
  verdict_yes: "accent",
  emphasis: "big_type",
};

function variant(key: string, revision: number) {
  let hash = 2166136261;
  for (const c of key) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return ((hash >>> 0) + revision) % 3;
}

/** Anchor the strip and first change to spoken words, preferring tension inside the hook interval. */
export function opening(
  { analysis, transcript, cut }: EditPlanInput,
  decisions: PlanDecision[],
): Hook {
  const { words } = transcript;
  const { beats, hookCandidates: candidates } = analysis;
  const chosen = candidates.findIndex((c) => c.sourceStartMs === words[0]!.sourceStartMs);
  const opening = beats[0]!;
  const last = opening.words.last;
  const focus = opening.emphasis ?? 0;
  const clause = words.findIndex(
    (w, i) =>
      i >= last - 5 &&
      i <= last - 2 &&
      i <= focus &&
      /^(kitn[aei]|kaise|kyun|why|how|what|which)$/i.test(w.roman),
  );
  const first = clause >= 0 ? clause : Math.max(0, Math.min(focus - 3, last - 5));
  const title = last < 2 ? null : { first, last: Math.min(first + 5, last) };
  const tension = beats.map((b) => b.emphasis).filter((i): i is number => i !== null);
  const inRange = (i: number) => words[i]!.cutStartMs >= 1500 && words[i]!.cutStartMs <= 3600;
  const index = tension.find(inRange) ?? words.findIndex((_, i) => inRange(i) && i > 0);
  const firstCutMs = words[index >= 0 ? index : focus]?.cutStartMs || null;
  const trimmed = cut.removed.some((r) => r.why === "outside_window");
  decisions.push(
    {
      stage: "window",
      subject: "cut",
      choice: trimmed ? "sentence window" : "whole cut",
      reason: trimmed
        ? "Strongest fitting opener through a resolved sentence"
        : "Keep the supplied edit intact",
      rejected: trimmed ? ["speech outside the selected range"] : ["trimming"],
    },
    {
      stage: "hook",
      subject: opening.id,
      choice: candidates[chosen]!.firstWords,
      reason: candidates[chosen]!.reasons.join(". "),
      rejected: candidates
        .filter((_, i) => i !== chosen)
        .map((c) => c.firstWords + " (score " + String(c.total) + ", outside opening)"),
    },
    {
      stage: "hook",
      subject: "title",
      choice: title
        ? words
            .slice(title.first, title.last + 1)
            .map((w) => w.roman)
            .join(" ")
        : "none",
      reason: title ? "Contiguous opening words around emphasis" : "Fewer than three words",
      rejected: ["rewritten promise"],
    },
    {
      stage: "hook",
      subject: "first cut",
      choice: firstCutMs === null ? "hold" : String(firstCutMs) + " ms",
      reason:
        index >= 0
          ? "Spoken onset in the hook interval, preferring emphasis"
          : "No onset in the interval, use opening emphasis if after frame zero",
      rejected: ["off-word cut"],
    },
  );
  return { candidates, chosen, title, firstCutMs };
}

/** Budget cards in spoken order and leave a reason for each skipped beat. */
export function cutaways(input: EditPlanInput, hook: Hook, decisions: PlanDecision[]) {
  const { analysis, look, transcript, revision, feedback } = input;
  const { words, cutDurationMs: end } = transcript;
  const { maxShare, minGapMs } = LOOKS[look.id].cutaways;
  const cards: Cutaway[] = [];
  const request = revision ? (feedback?.toLowerCase() ?? "") : "";
  const fewer =
    /fewer|too many|less|reduce|busy|remove/.test(request) && /card|cutaway|busy/.test(request);
  const change = /variant|layout|clipp|overlap|off.?screen/.test(request);
  const target = request.match(/\b[bc]\d+\b/)?.[0]?.toUpperCase();
  let used = 0;
  for (const beat of analysis.beats) {
    const graphic = graphics[beat.kinds[0]!];
    const startMs = words[beat.words.first]!.cutStartMs;
    const final = beat.words.last === words.length - 1;
    const duration = final
      ? end - startMs
      : Math.min(3000, Math.max(1200, words[beat.words.last]!.cutEndMs - startMs));
    const endMs = (startMs + duration) as CutMs;
    const previous = cards.at(-1);
    const skip = !maxShare
      ? "Look has no cards"
      : !graphic
        ? "Plain statement"
        : startMs < Math.max(3000, hook.firstCutMs ?? 0)
          ? "Protect the opening face"
          : previous && startMs - previous.endMs < minGapMs
            ? "Minimum card gap"
            : used + duration > end * maxShare
              ? "Card share exhausted"
              : duration < 1200 || duration > 3000 || endMs > end
                ? "Too little time to read"
                : transcript.gaps.some((g) => g.cutStartMs < endMs && g.cutEndMs > startMs)
                  ? "Untrusted speech interval"
                  : null;
    if (skip || !graphic) {
      decisions.push({
        stage: "cutaway",
        subject: beat.id,
        choice: "hold footage",
        reason: skip ?? "No design",
        rejected: [graphic ?? "card"],
      });
      continue;
    }
    const id = "C" + String(cards.length + 1);
    const revise = change && (!target || target === id || target === beat.id);
    const v = variant(look.id + "|" + beat.id, revise ? revision : 0);
    cards.push({ id, beat: beat.id, graphic, startMs, endMs, variant: v });
    used += duration;
    decisions.push({
      stage: "cutaway",
      subject: id,
      choice: graphic + " variant " + String(v),
      reason:
        beat.id +
        " leads with " +
        beat.kinds[0]! +
        (revise ? ", revision " + String(revision) + " requests a new design" : ""),
      rejected: ["plain footage", ...beat.kinds.slice(1)],
    });
  }
  if (fewer) {
    const remove = target
      ? cards.filter((c) => c.id === target || c.beat === target)
      : cards.slice(Math.max(0, cards.length - revision));
    for (const c of remove) {
      cards.splice(cards.indexOf(c), 1);
      decisions.push({
        stage: "cutaway",
        subject: c.id,
        choice: "hold footage",
        reason: "Revision " + String(revision) + " asks for fewer cards",
        rejected: [c.graphic + " on " + c.beat],
      });
    }
  }
  return cards;
}

/** Alternate hard crops at visible phrase boundaries, holding each to the next transition. */
export function cameraMoves(
  input: EditPlanInput,
  hook: Hook,
  cards: Cutaway[],
  decisions: PlanDecision[],
) {
  const { look, transcript, captions, analysis } = input;
  const moves: CameraMove[] = [];
  if (look.id === "minimal") {
    const boundaries = new Set([
      ...captions.groups.map((g) => g.words.first),
      ...analysis.beats.map((b) => b.words.first),
    ]);
    for (const index of [...boundaries].sort((a, b) => a - b)) {
      const atMs = transcript.words[index]!.cutStartMs;
      if (
        atMs < (hook.firstCutMs ?? 1500) ||
        atMs - (moves.at(-1)?.atMs ?? 0) < 1000 ||
        (hook.firstCutMs !== null && atMs !== hook.firstCutMs && atMs - hook.firstCutMs < 1000) ||
        cards.some((c) => atMs >= c.startMs && atMs < c.endMs)
      )
        continue;
      const scale = moves.length % 2 ? 1 : 1.14;
      const id = "M" + String(moves.length + 1);
      const previous = moves.at(-1);
      if (previous) previous.durationMs = atMs - previous.atMs;
      moves.push({
        id,
        kind: "crop_cut",
        atMs,
        scale,
        durationMs: transcript.cutDurationMs - atMs,
      });
      decisions.push({
        stage: "camera",
        subject: id,
        choice: String(scale) + "x",
        reason: "Alternate at a visible phrase boundary",
        rejected: ["mid-phrase zoom"],
      });
    }
  }
  if (!moves.length)
    decisions.push({
      stage: "camera",
      subject: look.id,
      choice: "hold",
      reason:
        look.id === "minimal" ? "No eligible phrase boundary" : "No alternating crops in this look",
      rejected: ["punch"],
    });
  return moves;
}
