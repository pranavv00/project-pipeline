import type { CandidateId, EditorDecision } from "@studio/core";
import type {
  BriefResult,
  Idea,
  IdeaOutcome,
  ResearchActivities,
  ResearchInput,
  ResearchResult,
} from "./types";

/**
 * One brand's research for one day: scout, analyst, editor-in-chief.
 *
 * This function is the only place the order of the research stages is
 * written down. It runs inside a Temporal workflow in production and
 * in-process for the CLI and tests, so it must stay deterministic: no clock,
 * no randomness, no I/O. Everything it needs comes through `acts`.
 */
export async function researchBrandDay(
  acts: ResearchActivities,
  input: ResearchInput,
): Promise<ResearchResult> {
  const scouted = await acts.scout(input);
  const result: ResearchResult = {
    day: input.day,
    sources: scouted.sources,
    repeatsDropped: scouted.repeatsDropped,
    ideas: [],
  };
  if (scouted.shortlist.length === 0) return result;

  // Briefs do not depend on each other, so one bad brief costs one idea, not the day.
  const briefs = await Promise.all(
    scouted.shortlist.map((idea) =>
      acts.writeBrief({ brandId: input.brandId, videoId: idea.videoId }),
    ),
  );

  // The budget is shared by the whole day, so one over_budget brief means every
  // later step would hit it too. Check all of them before dropping any idea, so
  // a stopped day leaves every idea as a candidate for the operator to see.
  const overBudget = briefs.find(
    (brief): brief is Extract<BriefResult, { ok: false }> =>
      !brief.ok && brief.stop === "over_budget",
  );
  if (overBudget) {
    result.stopped = { stage: "analyst", stop: overBudget.stop, detail: overBudget.detail };
    await acts.alertResearchStopped({ ...input, stage: "analyst", detail: overBudget.detail });
    return result;
  }

  const briefed: Idea[] = [];
  for (const [index, idea] of scouted.shortlist.entries()) {
    const brief = briefs[index]!;
    if (brief.ok) {
      briefed.push(idea);
      continue;
    }
    await acts.dropIdea({
      videoId: idea.videoId,
      reason: `The analyst could not brief it: ${brief.detail}`,
    });
    result.ideas.push(dropped(idea, brief.detail));
  }
  if (briefed.length === 0) return result;

  const decided = await acts.decideTopics({
    ...input,
    videoIds: briefed.map((idea) => idea.videoId),
  });
  if (!decided.ok) {
    // No ruling means nothing is approved. The ideas wait as candidates.
    result.stopped = { stage: "editor_in_chief", stop: decided.stop, detail: decided.detail };
    await acts.alertResearchStopped({ ...input, stage: "editor_in_chief", detail: decided.detail });
    return result;
  }

  // Admit in the scout's rank order, whatever order the editor answered in,
  // and only for ideas briefed in this run. An idea the editor did not rule on
  // stays a candidate.
  const rulings = rulingsByCandidate(decided.decisions);
  for (const idea of briefed) {
    const decision = rulings.get(idea.candidateId);
    if (decision) result.ideas.push(await acts.admitIdea({ brandId: input.brandId, decision }));
  }
  return result;
}

/**
 * One ruling per candidate. A candidate the editor ruled on twice in different
 * ways has no clear ruling, so it gets none and stays a candidate.
 */
function rulingsByCandidate(decisions: EditorDecision[]): Map<CandidateId, EditorDecision> {
  const rulings = new Map<CandidateId, EditorDecision>();
  const conflicted = new Set<CandidateId>();
  for (const decision of decisions) {
    const earlier = rulings.get(decision.candidateId);
    if (earlier && JSON.stringify(earlier) !== JSON.stringify(decision)) {
      conflicted.add(decision.candidateId);
    }
    rulings.set(decision.candidateId, earlier ?? decision);
  }
  for (const id of conflicted) rulings.delete(id);
  return rulings;
}

function dropped(idea: Idea, detail: string): IdeaOutcome {
  return {
    videoId: idea.videoId,
    candidateId: idea.candidateId,
    status: "rejected",
    topic: idea.title,
    reason: `The analyst could not brief it: ${detail}`,
  };
}
