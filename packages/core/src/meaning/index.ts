import { readableCaptions } from "./captions";
import {
  EditPlan,
  FOOTAGE_SCHEMA_VERSION,
  LOOKS,
  type BuildEditPlan,
  type PlanDecision,
} from "../footage";
import { missingRequirement, requestsLookChange } from "./look";
import { opening, cutaways, cameraMoves } from "./picture";
import { scheduleSounds } from "./sound";
export { analyseSpeech } from "./analysis";
export { chooseWindow, type WindowResult } from "./window";
export * from "./moments";
export { chooseLook, missingRequirement, reviseLook } from "./look";

/** Assemble and validate the complete edit once, returning an explicit refusal on inconsistent inputs. */
export const buildEditPlan: BuildEditPlan = (input) => {
  const { clip, cut, analysis, look, transcript, framing, captions: supplied } = input;
  const { beats, hookCandidates } = analysis;
  const missing = missingRequirement(analysis, look.id);
  if (missing)
    return {
      ok: false,
      reason: `The ${look.id} look needs a ${missing.replace("_", " ")} in what you say, and there is none. Choose another look.`,
    };
  const framed = framing.map((f) => f.aspect);
  const aspects = framed.filter((a) => LOOKS[look.id].aspects.includes(a));
  if (!aspects.length)
    return {
      ok: false,
      reason: look.id + " has no layout for the framed aspects: " + framed.join(", "),
    };
  if (
    cut.sourceSha256 !== clip.normalised.sha256 ||
    cut.sourceDurationMs !== clip.normalised.durationMs
  )
    return { ok: false, reason: "Cut belongs to a different normalised clip" };
  if (!hookCandidates.some((c) => c.sourceStartMs === transcript.words[0]?.sourceStartMs))
    return { ok: false, reason: "No hook candidate opens this transcript" };
  if (
    !beats.length ||
    beats.some(
      (b) =>
        b.words.last >= transcript.words.length ||
        b.words.first < 0 ||
        b.words.first > b.words.last ||
        [...b.items, ...b.numbers].some(
          (part) =>
            part.words.first < b.words.first ||
            part.words.last > b.words.last ||
            part.words.first > part.words.last,
        ) ||
        (b.kinds.includes("number") && !b.numbers.length) ||
        (b.emphasis !== null && (b.emphasis < 0 || b.emphasis >= transcript.words.length)),
    ) ||
    supplied.groups.some(
      (g) =>
        g.words.first < 0 ||
        g.words.first > g.words.last ||
        g.words.last >= transcript.words.length,
    )
  )
    return { ok: false, reason: "Beat or caption outside transcript" };
  const captions = supplied.mode === "typography" ? supplied : readableCaptions(input);
  const decisions: PlanDecision[] = [];
  const dropped = framed.filter((a) => !aspects.includes(a));
  if (dropped.length)
    decisions.push({
      stage: "look",
      subject: "aspects",
      choice: aspects.join(", "),
      reason: look.id + " is drawn for " + LOOKS[look.id].aspects.join(", ") + " only",
      rejected: dropped,
    });
  if (input.revision > 0 && requestsLookChange(input.feedback)) {
    if (look.how === "operator")
      decisions.push({
        stage: "look",
        subject: "revision",
        choice: look.id,
        reason: "Operator chose this look",
        rejected: ["reviewer look change"],
      });
    else
      decisions.push({
        stage: "look",
        subject: "revision",
        choice: look.id,
        reason: "Use the revised selection supplied with its matching captions",
        rejected: ["changing the look after caption grouping"],
      });
  }
  const hook = opening(input, decisions);
  for (const beat of beats) {
    const emphasis = beat.emphasis === null ? "none" : transcript.words[beat.emphasis]!.roman;
    const evidence = [
      ...beat.numbers.map((n) => n.display + " = " + String(n.value)),
      ...beat.items.map((item) => item.label),
      ...(beat.comparison
        ? [beat.comparison.left.label + " vs " + beat.comparison.right.label]
        : []),
      ...beat.concepts.map((c) => c.name + " at word " + String(c.word)),
    ];
    decisions.push({
      stage: "beat",
      subject: beat.id,
      choice: beat.kinds.join(", "),
      reason: `Emphasis on ${emphasis} by negation, number, concept and word length. ${evidence.join(", ") || "No structured detail"}.`,
      rejected: beat.kinds.includes("statement") ? ["unsupported graphic"] : ["plain statement"],
    });
  }
  decisions.push(
    {
      stage: "look",
      subject: "look",
      choice: look.id,
      reason: look.reason,
      rejected:
        look.how === "operator"
          ? ["automatic selection"]
          : look.reason
              .split(". ")
              .filter((line) => line.includes("failed") || line.includes("unavailable")),
    },
    {
      stage: "caption",
      subject: "captions",
      choice: captions.mode,
      reason:
        captions === supplied
          ? "Use supplied groups and framing unchanged"
          : "Fit readable phrases and select spoken emphasis",
      rejected: captions === supplied ? ["regrouping"] : ["unchanged caption groups"],
    },
  );
  const cards = cutaways(input, hook, decisions);
  const camera = cameraMoves({ ...input, captions }, hook, cards, decisions);
  const sounds = scheduleSounds(input, hook, cards, camera, decisions);
  const parsed = EditPlan.safeParse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    clipSha256: clip.original.sha256,
    cut,
    transcript,
    aspects,
    framing,
    beats,
    hook,
    look,
    captions,
    cutaways: cards,
    camera,
    sounds,
    decisions,
  });
  return parsed.success
    ? { ok: true, plan: parsed.data }
    : {
        ok: false,
        reason: parsed.error.issues
          .map((issue) => issue.path.join(".") + " " + issue.message)
          .join(". "),
      };
};
