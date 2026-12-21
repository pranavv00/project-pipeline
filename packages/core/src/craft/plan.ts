import {
  CraftReport,
  FOOTAGE_SCHEMA_VERSION,
  LOOKS,
  cutToSource,
  type CaptionGroup,
  type CheckPlan,
  type CraftFinding,
  type CutMs,
  type EditPlan,
  type FramingTrack,
} from "../footage";
import { CRAFT_RULES, type CraftRuleId } from "./registry";

const asCutMs = (ms: number): CutMs => Math.max(0, Math.round(ms)) as CutMs;

function pushFinding(
  findings: CraftFinding[],
  ruleId: CraftRuleId,
  reason: string,
  atMs: number | null,
) {
  findings.push({
    rule: ruleId,
    severity: CRAFT_RULES[ruleId].severity,
    reason,
    atMs: atMs === null ? null : asCutMs(atMs),
  });
}

function groupText(plan: EditPlan, group: CaptionGroup): string {
  return plan.transcript.words
    .slice(group.words.first, group.words.last + 1)
    .map((w) => w.roman)
    .join(" ");
}

function hasFaceInCutRange(
  plan: EditPlan,
  framing: FramingTrack,
  cutStartMs: number,
  cutEndMs: number,
): boolean {
  const sourceStart = cutToSource(plan.cut, Math.max(0, cutStartMs));
  const sourceEnd = cutToSource(plan.cut, Math.min(plan.cut.cutDurationMs, cutEndMs));
  const keys = framing.keys;
  let active = keys[0]!;
  for (const key of keys) {
    if (key.sourceMs <= sourceStart) active = key;
    else break;
  }
  if (active.face !== null) return true;
  return keys.some(
    (key) => key.sourceMs > sourceStart && key.sourceMs < sourceEnd && key.face !== null,
  );
}

function mergeIntervals(intervals: [number, number][]): [number, number][] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i]!;
    const last = merged.at(-1)!;
    if (start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function checkFirstFrame(plan: EditPlan, findings: CraftFinding[]) {
  const { startToleranceMs, openingPadMs } = CRAFT_RULES.first_frame_designed.threshold;
  const captionAtZero = plan.captions.groups.some((g) => g.startMs <= startToleranceMs);
  const titleAtZero = plan.hook.title !== null;
  const cutawayAtZero = plan.cutaways.some((c) => c.startMs <= startToleranceMs);
  const typographyAtZero =
    plan.captions.mode === "typography" &&
    (plan.transcript.words[0]?.cutStartMs ?? Infinity) < openingPadMs;
  if (!captionAtZero && !titleAtZero && !cutawayAtZero && !typographyAtZero) {
    pushFinding(
      findings,
      "first_frame_designed",
      `No caption, title strip, or cutaway card is on screen at 0 ms (wanted one within ${startToleranceMs} ms of the first frame).`,
      0,
    );
  }
}

function checkFirstPictureChange(plan: EditPlan, findings: CraftFinding[]) {
  const { minMs, maxMs, wordToleranceMs } = CRAFT_RULES.first_picture_change.threshold;
  const candidates = [
    ...plan.cutaways.map((c) => c.startMs).filter((t) => t > 0),
    ...plan.camera.map((m) => m.atMs).filter((t) => t > 0),
  ];
  const firstChange =
    plan.hook.firstCutMs ?? (candidates.length > 0 ? Math.min(...candidates) : null);

  if (firstChange === null) {
    pushFinding(
      findings,
      "first_picture_change",
      `No first picture change found (wanted one between ${minMs} ms and ${maxMs} ms on a spoken word).`,
      0,
    );
    return;
  }

  const problems: string[] = [];
  if (firstChange < minMs || firstChange > maxMs) {
    problems.push(`lands at ${firstChange} ms (wanted ${minMs}-${maxMs} ms)`);
  }
  const onWord = plan.transcript.words.some(
    (w) =>
      firstChange >= w.cutStartMs - wordToleranceMs && firstChange <= w.cutEndMs + wordToleranceMs,
  );
  if (!onWord) {
    problems.push(`is not on a spoken word (within ${wordToleranceMs} ms)`);
  }
  if (problems.length > 0) {
    pushFinding(
      findings,
      "first_picture_change",
      `First picture change ${problems.join(" and ")}.`,
      firstChange,
    );
  }
}

function checkEarlyCards(plan: EditPlan, findings: CraftFinding[]) {
  const { protectedUntilMs } = CRAFT_RULES.no_early_card_over_face.threshold;
  for (const cutaway of plan.cutaways) {
    if (cutaway.startMs >= protectedUntilMs) continue;
    const overlapEnd = Math.min(cutaway.endMs, protectedUntilMs);
    const coversDetectedFace = plan.framing.some((track) =>
      hasFaceInCutRange(plan, track, cutaway.startMs, overlapEnd),
    );
    if (coversDetectedFace) {
      pushFinding(
        findings,
        "no_early_card_over_face",
        `Cutaway ${cutaway.id} (${cutaway.graphic}) starts at ${cutaway.startMs} ms while a face is detected (no card may cover the face in the first ${protectedUntilMs} ms; Cutaway carries no screen box).`,
        cutaway.startMs,
      );
    }
  }
}

function checkPictureChangeInterval(plan: EditPlan, findings: CraftFinding[]) {
  const { defaultMaxMs, byLook } = CRAFT_RULES.picture_change_interval.threshold;
  const maxIntervalMs = (byLook as Partial<Record<string, number>>)[plan.look.id] ?? defaultMaxMs;
  const end = plan.cut.cutDurationMs;
  const rawPoints = [
    0,
    end,
    ...(plan.hook.firstCutMs !== null ? [plan.hook.firstCutMs] : []),
    ...plan.cutaways.flatMap((c) => [c.startMs, c.endMs]),
    ...plan.camera.flatMap((m) => [m.atMs, m.atMs + m.durationMs]),
    ...(plan.captions.mode === "typography" ? plan.transcript.words.map((w) => w.cutStartMs) : []),
  ];
  const points = [...new Set(rawPoints)].filter((t) => t >= 0 && t <= end).sort((a, b) => a - b);

  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1]!;
    const stop = points[i]!;
    const gap = stop - start;
    if (gap > maxIntervalMs) {
      pushFinding(
        findings,
        "picture_change_interval",
        `No picture change for ${gap} ms from ${start} ms to ${stop} ms (look "${plan.look.id}" allows at most ${maxIntervalMs} ms).`,
        start,
      );
    }
  }
}

function checkCutaways(plan: EditPlan, findings: CraftFinding[]) {
  const spec = LOOKS[plan.look.id].cutaways;
  const sorted = [...plan.cutaways].sort((a, b) => a.startMs - b.startMs);

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    const gap = curr.startMs - prev.endMs;
    if (gap < spec.minGapMs) {
      pushFinding(
        findings,
        "cutaway_spacing",
        `Cutaway ${curr.id} starts ${gap} ms after ${prev.id} ends (look "${plan.look.id}" requires at least ${spec.minGapMs} ms between cutaways).`,
        curr.startMs,
      );
    }
  }

  if (sorted.length > 0) {
    const totalMs = sorted.reduce((sum, c) => sum + (c.endMs - c.startMs), 0);
    const share = totalMs / plan.cut.cutDurationMs;
    if (share > spec.maxShare + 1e-9) {
      const pct = (share * 100).toFixed(1);
      const maxPct = (spec.maxShare * 100).toFixed(1);
      pushFinding(
        findings,
        "cutaway_share",
        `Cutaways cover ${pct}% of the edit (${totalMs} of ${plan.cut.cutDurationMs} ms; look "${plan.look.id}" allows at most ${maxPct}%).`,
        sorted[0]!.startMs,
      );
    }
  }
}

function checkCaptions(plan: EditPlan, findings: CraftFinding[]) {
  if (plan.captions.mode === "typography") return;

  const captionSpec = LOOKS[plan.look.id].captions;
  const { min: minKeyWords, max: maxKeyWords } = CRAFT_RULES.key_word_count.threshold;
  const { minDurationMs, maxCharsPerSecond } = CRAFT_RULES.caption_read_time.threshold;
  const keyWordIndices = plan.captions.groups.flatMap((g) => g.keyWords);

  if (keyWordIndices.length < minKeyWords || keyWordIndices.length > maxKeyWords) {
    const atMs =
      keyWordIndices.length > maxKeyWords
        ? (plan.transcript.words[keyWordIndices[maxKeyWords]!]?.cutStartMs ?? 0)
        : 0;
    pushFinding(
      findings,
      "key_word_count",
      `Found ${keyWordIndices.length} caption key words across the clip (wanted ${minKeyWords}-${maxKeyWords}).`,
      atMs,
    );
  }

  for (const group of plan.captions.groups) {
    const wordCount = group.words.last - group.words.first + 1;
    if (wordCount < captionSpec.minWords || wordCount > captionSpec.maxWords) {
      pushFinding(
        findings,
        "caption_group_size",
        `Caption group has ${wordCount} words (look "${plan.look.id}" allows ${captionSpec.minWords}-${captionSpec.maxWords} words).`,
        group.startMs,
      );
    }

    const shown = groupText(plan, group);
    if (shown.length > captionSpec.maxChars) {
      pushFinding(
        findings,
        "caption_group_chars",
        `Caption "${shown}" is ${shown.length} characters (look "${plan.look.id}" allows at most ${captionSpec.maxChars}).`,
        group.startMs,
      );
    }

    const durationMs = group.endMs - group.startMs;
    const requiredMs = Math.max(
      minDurationMs,
      Math.ceil((shown.length / maxCharsPerSecond) * 1000),
    );
    if (durationMs < requiredMs) {
      pushFinding(
        findings,
        "caption_read_time",
        `Caption "${shown}" (${shown.length} chars) stays on screen ${durationMs} ms (wanted at least ${requiredMs} ms: >= ${minDurationMs} ms and <= ${maxCharsPerSecond} chars/s).`,
        group.startMs,
      );
    }
  }
}

function checkDeadStretches(plan: EditPlan, findings: CraftFinding[]) {
  const { maxMs } = CRAFT_RULES.dead_stretch.threshold;
  const end = plan.cut.cutDurationMs;
  const active = mergeIntervals([
    ...plan.transcript.words.map((w): [number, number] => [w.cutStartMs, w.cutEndMs]),
    ...plan.camera.map((m): [number, number] => [m.atMs, m.atMs + m.durationMs]),
    ...plan.transcript.gaps.map((g): [number, number] => [g.cutStartMs, g.cutEndMs]),
  ]);

  const visualEvents = [
    ...(plan.hook.firstCutMs !== null ? [plan.hook.firstCutMs] : []),
    ...plan.cutaways.flatMap((c) => [c.startMs, c.endMs]),
    ...plan.captions.groups.flatMap((g) => [g.startMs, g.endMs]),
  ];

  const checkGap = (start: number, stop: number) => {
    if (stop <= start) return;
    const splits = visualEvents.filter((t) => t > start && t < stop).sort((a, b) => a - b);
    const bounds = [start, ...new Set(splits), stop];
    for (let i = 1; i < bounds.length; i++) {
      const a = bounds[i - 1]!;
      const b = bounds[i]!;
      if (b - a > maxMs) {
        pushFinding(
          findings,
          "dead_stretch",
          `Nothing changes for ${b - a} ms from ${a} ms to ${b} ms (maximum allowed is ${maxMs} ms).`,
          a,
        );
      }
    }
  };

  let cursor = 0;
  for (const [start, stop] of active) {
    checkGap(cursor, start);
    cursor = Math.max(cursor, stop);
  }
  checkGap(cursor, end);
}

function checkTranscriptGaps(plan: EditPlan, findings: CraftFinding[]) {
  for (const gap of plan.transcript.gaps) {
    for (const cutaway of plan.cutaways) {
      if (cutaway.startMs < gap.cutEndMs && cutaway.endMs > gap.cutStartMs) {
        const label = cutaway.graphic === "stat" ? "number card" : "word-timed graphic";
        pushFinding(
          findings,
          "no_word_timed_in_gap",
          `Cutaway ${cutaway.id} (${label}, ${cutaway.startMs}-${cutaway.endMs} ms) overlaps transcript gap ${gap.cutStartMs}-${gap.cutEndMs} ms (${gap.why}).`,
          Math.max(cutaway.startMs, gap.cutStartMs),
        );
      }
    }
    for (const group of plan.captions.groups) {
      if (
        group.keyWords.length > 0 &&
        group.startMs < gap.cutEndMs &&
        group.endMs > gap.cutStartMs
      ) {
        pushFinding(
          findings,
          "no_word_timed_in_gap",
          `Caption group with key words (${group.startMs}-${group.endMs} ms) overlaps transcript gap ${gap.cutStartMs}-${gap.cutEndMs} ms (${gap.why}).`,
          gap.cutStartMs,
        );
      }
    }
    for (const cue of plan.sounds) {
      if (
        (cue.cause.change === "number_tick" || cue.cause.change === "number_land") &&
        cue.hitMs >= gap.cutStartMs &&
        cue.hitMs <= gap.cutEndMs
      ) {
        pushFinding(
          findings,
          "no_word_timed_in_gap",
          `Sound cue ${cue.id} (${cue.cause.change}) falls inside transcript gap ${gap.cutStartMs}-${gap.cutEndMs} ms (${gap.why}).`,
          cue.hitMs,
        );
      }
    }
  }
}

function checkSounds(plan: EditPlan, findings: CraftFinding[]) {
  const { minGapMs, loudGainDbAbove, quietEffects } = CRAFT_RULES.sound_loud_spacing.threshold;
  const { maxConsecutive } = CRAFT_RULES.sound_no_triple_repeat.threshold;
  const quiet = new Set<string>(quietEffects);

  const sorted = [...plan.sounds].sort((a, b) => a.hitMs - b.hitMs || a.id.localeCompare(b.id));
  const loud = sorted.filter((s) => !quiet.has(s.effect) && s.gainDb > loudGainDbAbove);

  for (let i = 1; i < loud.length; i++) {
    const prev = loud[i - 1]!;
    const curr = loud[i]!;
    const gap = curr.hitMs - prev.hitMs;
    if (gap < minGapMs) {
      pushFinding(
        findings,
        "sound_loud_spacing",
        `Loud sound ${curr.id} (${curr.effect}, ${curr.gainDb} dB) hits ${gap} ms after ${prev.id} (${prev.effect}, ${prev.gainDb} dB); wanted at least ${minGapMs} ms between loud sounds.`,
        curr.hitMs,
      );
    }
  }

  let runLength = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.effect === sorted[i - 1]!.effect) {
      runLength += 1;
      if (runLength > maxConsecutive) {
        pushFinding(
          findings,
          "sound_no_triple_repeat",
          `Sound effect "${sorted[i]!.effect}" appears ${runLength} times in a row at ${sorted[i]!.id} (maximum ${maxConsecutive} consecutive).`,
          sorted[i]!.hitMs,
        );
      }
    } else {
      runLength = 1;
    }
  }
}

function checkFinalHolds(plan: EditPlan, findings: CraftFinding[]) {
  const end = plan.cut.cutDurationMs;
  const captionTol = CRAFT_RULES.final_caption_hold.threshold.endToleranceMs;
  const cardTol = CRAFT_RULES.final_card_hold.threshold.endToleranceMs;

  if (plan.captions.mode !== "typography") {
    const lastCaption = plan.captions.groups.at(-1);
    const lastWordEnd = plan.transcript.words.at(-1)!.cutEndMs;
    if (!lastCaption) {
      pushFinding(
        findings,
        "final_caption_hold",
        `Plan has no caption groups to hold to the end of the last heard word at ${lastWordEnd} ms.`,
        0,
      );
    } else if (lastCaption.endMs < lastWordEnd - captionTol) {
      pushFinding(
        findings,
        "final_caption_hold",
        `Last caption ends at ${lastCaption.endMs} ms, ${lastWordEnd - lastCaption.endMs} ms before the last heard word ends at ${lastWordEnd} ms (wanted within ${captionTol} ms).`,
        lastCaption.endMs,
      );
    }
  }

  if (plan.cutaways.length > 0) {
    const lastCard = plan.cutaways.reduce((best, c) => (c.endMs > best.endMs ? c : best));
    if (lastCard.endMs < end - cardTol) {
      pushFinding(
        findings,
        "final_card_hold",
        `Last cutaway ${lastCard.id} ends at ${lastCard.endMs} ms, ${end - lastCard.endMs} ms before the end at ${end} ms (wanted within ${cardTol} ms).`,
        lastCard.endMs,
      );
    }
  }
}

/** Run every pure craft rule over a validated `EditPlan` and return a `CraftReport`. */
export const checkPlan: CheckPlan = (plan) => {
  const findings: CraftFinding[] = [];
  checkFirstFrame(plan, findings);
  checkFirstPictureChange(plan, findings);
  checkEarlyCards(plan, findings);
  checkPictureChangeInterval(plan, findings);
  checkCutaways(plan, findings);
  checkCaptions(plan, findings);
  checkDeadStretches(plan, findings);
  checkTranscriptGaps(plan, findings);
  checkSounds(plan, findings);
  checkFinalHolds(plan, findings);

  return CraftReport.parse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    subject: "plan",
    passed: !findings.some((f) => f.severity === "fail"),
    findings,
  });
};
