import { BrandId, CandidateId, VideoId, type EditorDecision } from "@studio/core";
import { describe, expect, it } from "vitest";
import {
  researchBrandDay,
  type BriefResult,
  type DecideResult,
  type Idea,
  type IdeaOutcome,
  type ResearchActivities,
} from "../src/index";

const brandId = BrandId.parse("d3300000-0000-4000-8000-000000000001");
const input = { brandId, day: "2026-12-21" };

function idea(n: number): Idea {
  const hex = n.toString(16).padStart(12, "0");
  return {
    videoId: VideoId.parse(`00000000-0000-4000-8000-${hex}`),
    candidateId: CandidateId.parse(`11111111-1111-4111-8111-${hex}`),
    title: `Story ${n}`,
    url: `https://example.com/${n}`,
    source: "rss",
    scores: { outlier: null, velocity: null, fit: 7, novelty: 0.8, total: 70 - n },
  };
}

const approve = (i: Idea): EditorDecision => ({
  verdict: "approve",
  candidateId: i.candidateId,
  topic: `Our take on ${i.title}`,
  angle: "What it means for developers",
  reason: "Strong signal and a clear gap",
  freshnessHours: 36,
  breaking: false,
  sensitive: false,
});

function fakeActivities(shortlist: Idea[], overrides: Partial<ResearchActivities> = {}) {
  const calls: string[] = [];
  const acts: ResearchActivities = {
    scout: () => {
      calls.push("scout");
      return Promise.resolve({
        sources: [{ source: "rss", status: "ok", itemsRead: 12 }],
        shortlist,
        repeatsDropped: 0,
      });
    },
    writeBrief: ({ videoId }) => {
      calls.push(`brief:${videoId.slice(-2)}`);
      return Promise.resolve<BriefResult>({ ok: true });
    },
    decideTopics: ({ videoIds }) => {
      calls.push(`decide:${videoIds.length}`);
      return Promise.resolve<DecideResult>({
        ok: true,
        decisions: shortlist.filter((i) => videoIds.includes(i.videoId)).map(approve),
      });
    },
    admitIdea: ({ decision }) => {
      calls.push(`admit:${decision.candidateId.slice(-2)}`);
      const source = shortlist.find((i) => i.candidateId === decision.candidateId);
      return Promise.resolve<IdeaOutcome>({
        videoId: source?.videoId ?? idea(99).videoId,
        candidateId: decision.candidateId,
        status: decision.verdict === "approve" ? "approved" : "rejected",
        topic: decision.verdict === "approve" ? decision.topic : (source?.title ?? "unknown"),
        reason: decision.reason,
      });
    },
    dropIdea: ({ videoId }) => {
      calls.push(`drop:${videoId.slice(-2)}`);
      return Promise.resolve();
    },
    alertResearchStopped: ({ stage }) => {
      calls.push(`alert:${stage}`);
      return Promise.resolve();
    },
    ...overrides,
  };
  return { acts, calls };
}

describe("researchBrandDay adversarial checks", () => {
  it("approves nothing and alerts when decideTopics runs out of budget", async () => {
    const { acts, calls } = fakeActivities([idea(1), idea(2)], {
      decideTopics: () =>
        Promise.resolve<DecideResult>({ ok: false, stop: "over_budget", detail: "budget hit" }),
    });
    const result = await researchBrandDay(acts, input);
    expect(calls.filter((c) => c.startsWith("admit"))).toEqual([]);
    expect(calls.at(-1)).toBe("alert:editor_in_chief");
    expect(result.stopped).toEqual({
      stage: "editor_in_chief",
      stop: "over_budget",
      detail: "budget hit",
    });
  });

  it("stops without calling decideTopics when every brief fails with invalid_output", async () => {
    const { acts, calls } = fakeActivities([idea(1), idea(2)], {
      writeBrief: () =>
        Promise.resolve<BriefResult>({ ok: false, stop: "invalid_output", detail: "bad schema" }),
    });
    const result = await researchBrandDay(acts, input);
    expect(calls.filter((c) => c.startsWith("decide"))).toEqual([]);
    expect(calls.filter((c) => c.startsWith("admit"))).toEqual([]);
    expect(calls.filter((c) => c.startsWith("drop"))).toHaveLength(2);
    expect(result.ideas.every((i) => i.status === "rejected")).toBe(true);
  });

  // BUG: researchBrandDay loops through briefs in order and calls `dropIdea` on an earlier
  // `invalid_output` before noticing a later brief returned `over_budget`.
  it("does not drop ideas before checking whether any brief hit over_budget", async () => {
    const ideas = [idea(1), idea(2)];
    const { acts, calls } = fakeActivities(ideas, {
      writeBrief: ({ videoId }) =>
        Promise.resolve<BriefResult>(
          videoId === ideas[0]!.videoId
            ? { ok: false, stop: "invalid_output", detail: "bad schema" }
            : { ok: false, stop: "over_budget", detail: "budget exhausted" },
        ),
    });
    const result = await researchBrandDay(acts, input);
    expect(result.stopped?.stop).toBe("over_budget");
    expect(calls.filter((c) => c.startsWith("drop"))).toEqual([]);
  });

  // BUG: researchBrandDay trusts `decided.decisions` blindly without checking that each
  // decision's candidateId belongs to the briefed ideas, is unique, and runs in scout rank order.
  it("does not admit an unbriefed or duplicate candidateId returned by decideTopics", async () => {
    const ideas = [idea(1), idea(2)];
    const stranger = idea(9);
    const { acts, calls } = fakeActivities(ideas, {
      writeBrief: ({ videoId }) =>
        Promise.resolve<BriefResult>(
          videoId === ideas[0]!.videoId
            ? { ok: false, stop: "invalid_output", detail: "bad brief" }
            : { ok: true },
        ),
      decideTopics: () =>
        Promise.resolve<DecideResult>({
          ok: true,
          decisions: [
            approve(ideas[0]!),
            approve(ideas[1]!),
            approve(ideas[1]!),
            approve(stranger),
          ],
        }),
    });
    await researchBrandDay(acts, input);
    expect(calls.filter((c) => c.startsWith("admit"))).toEqual(["admit:02"]);
  });

  // BUG: research-orchestration types.ts documents that admitIdea runs in rank order
  // because the daily cap depends on it, but orchestration.ts iterates `decided.decisions`
  // in whatever order the editor agent returned them.
  it("admits ideas in scout rank order even if decideTopics returns them reversed", async () => {
    const ideas = [idea(1), idea(2), idea(3)];
    const { acts, calls } = fakeActivities(ideas, {
      decideTopics: () =>
        Promise.resolve<DecideResult>({
          ok: true,
          decisions: [approve(ideas[2]!), approve(ideas[0]!), approve(ideas[1]!)],
        }),
    });
    await researchBrandDay(acts, input);
    expect(calls.filter((c) => c.startsWith("admit"))).toEqual([
      "admit:01",
      "admit:02",
      "admit:03",
    ]);
  });
});
