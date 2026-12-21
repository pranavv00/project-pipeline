import {
  LOOKS,
  type BeatKind,
  type ChooseLook,
  type LookId,
  type SpeechAnalysis,
  type LookChoice,
} from "../footage";

/** Explain missing semantic requirements even for a manually supplied look. */
export function missingRequirement({ beats }: SpeechAnalysis, id: LookId) {
  return Object.entries(LOOKS[id].requires).find(
    ([kind, n]) => beats.filter((b) => b.kinds.includes(kind as BeatKind)).length < n,
  )?.[0];
}

function select(
  analysis: SpeechAnalysis,
  requested: LookId | null,
  available: readonly LookId[],
): LookChoice {
  if (available.length === 0)
    throw new RangeError("No look can be drawn: the available list is empty");
  if (requested !== null && !available.includes(requested))
    throw new RangeError(requested + " cannot be drawn today. Drawable: " + available.join(", "));
  const { beats } = analysis;
  const count = (...kinds: BeatKind[]) =>
    beats.reduce((n, b) => n + b.kinds.filter((k) => kinds.includes(k)).length, 0);
  const has = (...names: string[]) =>
    beats.some((b) => b.concepts.some((c) => names.includes(c.name)));
  const eligible = available.filter((id) => !missingRequirement(analysis, id));
  const rules: [string, boolean, string][] = [
    ["data", count("number") >= 2, "two number beats"],
    [
      "explainer",
      count("process", "list") >= 2 || has("learn", "steps", "idea"),
      "two process/list kinds or learning, steps or idea",
    ],
    ["wine", has("money", "salary", "company", "growth"), "money, salary, company or growth"],
    ["marquee", has("ai", "tech", "code", "phone", "data", "internet"), "technology concept"],
    [
      "retro",
      count("verdict_yes", "verdict_no", "emphasis") >= 3,
      "three verdict or emphasis kinds",
    ],
    [
      "kinetic",
      count("verdict_yes", "verdict_no", "emphasis") >= 3,
      "three verdict or emphasis kinds, no cutout needed",
    ],
    ["editorial", count("question") >= 2, "two questions"],
    [
      "chat",
      count("question") >= 1 && has("people", "social", "love", "happy"),
      "a question about people, posts or feelings",
    ],
    ["tape", has("home", "sad", "fail"), "home, sadness or a mistake"],
    ["marker", count("process", "list", "compare") >= 1, "one process, list or comparison"],
    ["cinematic", true, "default"],
    ["minimal", true, "fallback"],
  ];
  const trace = rules.map(
    ([name, match, why]) =>
      name +
      " (" +
      why +
      ") " +
      (match ? "matched" : "failed") +
      (eligible.some((id) => id === name) ? "" : " but unavailable or ineligible"),
  );
  if (requested !== null) {
    const missing = missingRequirement(analysis, requested);
    return {
      id: requested,
      how: "operator",
      rule: "operator",
      reason:
        "Operator chose " +
        requested +
        "." +
        (missing
          ? " It needs a " +
            missing +
            " beat and the speech has none, so the plan builder will refuse it."
          : "") +
        " " +
        trace.join(". "),
    };
  }
  const winner = rules.find(([name, match]) => match && eligible.some((id) => id === name));
  const id = eligible.find((id) => id === winner?.[0]) ?? eligible[0];
  if (!id) throw new RangeError("No available look meets its beat requirements");
  return {
    id,
    how: "rule",
    rule: winner?.[2] ?? "first eligible",
    reason: trace.join(". "),
  };
}

/** Apply the kit's ordered rules within the renderer's eligible set. */
export const chooseLook: ChooseLook = select;

/** Interpret explicit requests to switch looks separately from card design feedback. */
export function requestsLookChange(feedback: string | null) {
  return /(?:different|another|switch|change|replace|new|wrong|try) .{0,16}(?:look|style|minimal|editorial|collage|kinetic)|(?:look|style) (?:is wrong|doesn.t fit|change)/i.test(
    feedback ?? "",
  );
}

/** Rechoose before grouping captions when feedback requests a new automatic look. */
export function reviseLook(
  analysis: SpeechAnalysis,
  previous: LookChoice,
  available: readonly LookId[],
  revision: number,
  feedback: string | null,
): LookChoice {
  if (!revision || previous.how === "operator" || !requestsLookChange(feedback)) return previous;
  const alternatives = available.filter(
    (id) => id !== previous.id && !missingRequirement(analysis, id),
  );
  const named = alternatives.find((id) => feedback?.toLowerCase().includes(id));
  const choice = select(analysis, null, named ? [named] : alternatives);
  return {
    ...choice,
    reason: `Revision ${revision} replaced ${previous.id} after feedback. ${choice.reason}`,
  };
}
