import type { Idea, IdeaOutcome, ResearchActivities, ResearchInput, ResearchResult } from "./types";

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

  const briefed: Idea[] = [];
  for (const [index, idea] of scouted.shortlist.entries()) {
    const brief = briefs[index]!;
    if (brief.ok) {
      briefed.push(idea);
      continue;
    }
    if (brief.stop === "over_budget") {
      // The budget is shared by the whole day, so every later step would hit it too.
      // The ideas stay as candidates for the operator to see.
      result.stopped = { stage: "analyst", stop: brief.stop, detail: brief.detail };
      await acts.alertResearchStopped({ ...input, stage: "analyst", detail: brief.detail });
      return result;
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

  for (const decision of decided.decisions) {
    result.ideas.push(await acts.admitIdea({ brandId: input.brandId, decision }));
  }
  return result;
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
