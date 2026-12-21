import { CRAFT_RULES } from "../craft/registry";
import type {
  CutMs,
  EditPlanInput,
  PictureChange,
  PlanDecision,
  SoundCue,
  Cutaway,
  CameraMove,
  Hook,
} from "../footage";

interface Event {
  at: number;
  change: PictureChange;
  ref: string;
}

/** Schedule only visible causes and explain silence as well as hits. */
export function scheduleSounds(
  input: EditPlanInput,
  hook: Hook,
  cards: Cutaway[],
  camera: CameraMove[],
  decisions: PlanDecision[],
) {
  const {
    sounds,
    transcript,
    analysis: { beats },
  } = input;
  const events: Event[] = [];
  if (hook.firstCutMs !== null)
    events.push({
      at: hook.firstCutMs,
      change: "hook_cut",
      ref:
        beats.find((b) => transcript.words[b.words.last]!.cutEndMs > (hook.firstCutMs ?? 0))?.id ??
        beats[0]!.id,
    });
  for (const card of cards) {
    const { startMs, endMs, id: ref } = card;
    events.push(
      { at: startMs, change: "cutaway_in", ref },
      { at: endMs, change: "cutaway_out", ref },
    );
    const beat = beats.find((b) => b.id === card.beat)!;
    function reveal(change: PictureChange, word: number) {
      const at = transcript.words[word]!.cutStartMs;
      if (at >= startMs && at < endMs) events.push({ at, change, ref: beat.id });
    }
    if (card.graphic === "stat") {
      const number = beat.numbers[0]!;
      reveal("number_tick", number.words.first);
      const land = Math.min(endMs - 100, transcript.words[number.words.last]!.cutEndMs);
      if (land > transcript.words[number.words.first]!.cutStartMs)
        events.push({ at: land, change: "number_land", ref: beat.id });
    }
    if (["tiles", "flow", "list"].includes(card.graphic))
      for (const item of beat.items) reveal("list_item", item.words.first);
    if (card.graphic === "stamp" || card.graphic === "accent")
      reveal("verdict", beat.emphasis ?? beat.words.first);
  }
  for (const move of camera)
    if (move.atMs !== hook.firstCutMs || !sounds.hook_cut)
      events.push({ at: move.atMs, change: "camera_punch", ref: move.id });
  const cues: SoundCue[] = [];
  const { minGapMs, loudGainDbAbove, quietEffects } = CRAFT_RULES.sound_loud_spacing.threshold;
  const quiet = new Set<string>(quietEffects);
  let lastLoud = -Infinity;
  for (const { at, change, ref } of events.sort((a, b) => a.at - b.at)) {
    const hitMs = (at + 33) as CutMs;
    const entry = sounds[change];
    const loud = entry && entry.gainDb > loudGainDbAbove && !quiet.has(entry.effect);
    const skip = !entry
      ? "No table entry"
      : hitMs >= transcript.cutDurationMs
        ? "Transient outside edit"
        : loud && hitMs - lastLoud < minGapMs
          ? `Loud hit within ${minGapMs} ms`
          : cues.at(-1)?.effect === entry.effect && cues.at(-2)?.effect === entry.effect
            ? "Third consecutive identical effect"
            : null;
    const subject = `${ref} ${change} at ${at} ms`;
    if (skip || !entry) {
      decisions.push({
        stage: "sound",
        subject,
        choice: "silence",
        reason: skip ?? "Missing effect",
        rejected: [entry?.effect ?? "unmapped effect"],
      });
      continue;
    }
    const id = "S" + String(cues.length + 1);
    cues.push({ id, ...entry, hitMs, cause: { change, ref } });
    if (loud) lastLoud = hitMs;
    decisions.push({
      stage: "sound",
      subject,
      choice: id + " " + entry.effect,
      reason: "Table gain, one frame after the visible change",
      rejected: ["on-frame transient"],
    });
  }
  return cues;
}
