import { CutList, Transcript, sourceToCut, type SpeechAnalysis } from "../footage";
import { analyseSpeech } from "./analysis";
import { resolved } from "./hooks";

/** One frame at 30 fps, rounded up. A shorter kept range cannot be drawn. */
const FRAME_MS = 34;

/** Move a window's edges off slivers of a kept range too short to draw, never past the speech. */
function snap(
  cut: CutList,
  window: { start: number; end: number },
  speech: { start: number; end: number },
) {
  let { start, end } = window;
  for (const { sourceStartMs, sourceEndMs, cutStartMs } of cut.kept) {
    const cutEndMs = cutStartMs + sourceEndMs - sourceStartMs;
    if (start < cutEndMs && cutEndMs - start < FRAME_MS && cutEndMs <= speech.start)
      start = cutEndMs;
    if (cutStartMs < end && end - cutStartMs < FRAME_MS && cutStartMs >= speech.end)
      end = cutStartMs;
  }
  return { start, end };
}

function narrow(cut: CutList, start: number, end: number) {
  const kept: { sourceStartMs: number; sourceEndMs: number; cutStartMs: number }[] = [];
  const removed: { sourceStartMs: number; sourceEndMs: number; why: string }[] = [...cut.removed];
  for (const range of cut.kept) {
    const { sourceStartMs: a, sourceEndMs: b, cutStartMs: t } = range;
    const left = Math.min(b, a + Math.max(0, start - t));
    const right = Math.max(a, Math.min(b, a + end - t));
    if (a < left) removed.push({ sourceStartMs: a, sourceEndMs: left, why: "outside_window" });
    if (right < b) removed.push({ sourceStartMs: right, sourceEndMs: b, why: "outside_window" });
    if (left < right)
      kept.push({ sourceStartMs: left, sourceEndMs: right, cutStartMs: t + left - a - start });
  }
  return CutList.parse({
    ...cut,
    kept,
    removed: removed.sort((a, b) => a.sourceStartMs - b.sourceStartMs),
    verified: null,
    cutDurationMs: end - start,
  });
}
/** A narrower edit that opens on the best hook and ends on a resolved sentence, or why none fits. */
export type WindowResult =
  | { ok: true; cut: CutList; transcript: Transcript; analysis: SpeechAnalysis }
  | { ok: false; reason: string };

/** Choose the stretch of the cut, at most targetMs long, that opens on the best hook and ends on a resolved sentence. */
export function chooseWindow(
  cut: CutList,
  transcript: Transcript,
  targetMs: number,
  analysis: SpeechAnalysis = analyseSpeech(transcript),
): WindowResult {
  if (cut.cutDurationMs <= targetMs) return { ok: true, cut, transcript, analysis };
  const { beats, hookCandidates } = analysis;
  const { words } = transcript;
  const scores = new Map(hookCandidates.map((c) => [c.sourceStartMs, c.total]));
  const starts = beats
    .map((b, i) => ({ i, score: scores.get(words[b.words.first]!.sourceStartMs) ?? 0 }))
    .sort((a, b) => b.score - a.score);
  for (const { i } of starts) {
    const first = beats[i]!.words.first;
    const start = words[first]!.cutStartMs;
    let last = -1;
    for (let j = i; j < beats.length; j++) {
      const b = beats[j]!;
      const w = words[b.words.last]!;
      if (w.cutEndMs - start > targetMs) break;
      const line = words
        .slice(b.words.first, b.words.last + 1)
        .map((w) => w.roman)
        .join(" ");
      const next = words[b.words.last + 1];
      if (
        (!next ||
          next.cutStartMs - w.cutEndMs >= 700 ||
          /[.!।]["'”)]?$/.test(w.heard) ||
          /[.!]["'”)]?$/.test(w.roman)) &&
        resolved(line, b)
      )
        last = b.words.last;
    }
    if (last < 0) continue;
    const finish = words[last]!.cutEndMs;
    const latest = Math.min(
      cut.cutDurationMs,
      words[last + 1]?.cutStartMs ?? Infinity,
      finish + 100,
      start + targetMs,
    );
    const earliest = Math.max(0, words[first - 1]?.cutEndMs ?? 0, start - 80, latest - targetMs);
    const { start: begin, end } = snap(
      cut,
      { start: earliest, end: latest },
      { start, end: finish },
    );
    const selected = narrow(cut, begin, end);
    const rebased = Transcript.parse({
      ...transcript,
      cutDurationMs: end - begin,
      words: words.slice(first, last + 1).map((w) => ({
        ...w,
        cutStartMs: sourceToCut(selected, w.sourceStartMs),
        cutEndMs: sourceToCut(selected, w.sourceEndMs),
      })),
      gaps: transcript.gaps
        .filter((g) => g.cutStartMs < end && g.cutEndMs > begin)
        .map((g) => ({
          ...g,
          cutStartMs: Math.max(0, g.cutStartMs - begin),
          cutEndMs: Math.min(g.cutEndMs, end) - begin,
        })),
    });
    // Keep the scores from the whole clip, for the openings this window still contains.
    const inWindow = new Set(rebased.words.map((w) => w.sourceStartMs));
    return {
      ok: true,
      cut: selected,
      transcript: rebased,
      analysis: {
        beats: analyseSpeech(rebased).beats,
        hookCandidates: hookCandidates.filter((c) => inWindow.has(c.sourceStartMs)),
      },
    };
  }
  return {
    ok: false,
    reason: "No complete, resolved sentence fits in " + String(targetMs) + " ms",
  };
}
