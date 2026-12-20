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

/** Activities that record every call, with behaviour a test can override. */
function fakeActivities(shortlist: Idea[], overrides: Partial<ResearchActivities> = {}) {
  const calls: string[] = [];
  const acts: ResearchActivities = {
    scout: () => {
      calls.push("scout");
      return Promise.resolve({
        sources: [{ source: "rss", status: "ok", itemsRead: 12 }],
        shortlist,
        repeatsDropped: 1,
      });
    },
    writeBrief: ({ videoId }) => {
      calls.push(`brief:${videoId.slice(-2)}`);
      return Promise.resolve<BriefResult>({ ok: true });
    },
    decideTopics: ({ videoIds }) => {
      calls.push(`decide:${videoIds.length}`);
      const decisions = shortlist.filter((i) => videoIds.includes(i.videoId)).map(approve);
      return Promise.resolve<DecideResult>({ ok: true, decisions });
    },
    admitIdea: ({ decision }) => {
      calls.push(`admit:${decision.candidateId.slice(-2)}`);
      const source = shortlist.find((i) => i.candidateId === decision.candidateId)!;
      return Promise.resolve<IdeaOutcome>({
        videoId: source.videoId,
        candidateId: source.candidateId,
        status: decision.verdict === "approve" ? "approved" : "rejected",
        topic: decision.verdict === "approve" ? decision.topic : source.title,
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

describe("researchBrandDay", () => {
  it("scouts, briefs every idea, asks the editor once, then admits in rank order", async () => {
    const { acts, calls } = fakeActivities([idea(1), idea(2), idea(3)]);
    const result = await researchBrandDay(acts, input);

    expect(calls).toEqual([
      "scout",
      "brief:01",
      "brief:02",
      "brief:03",
      "decide:3",
      "admit:01",
      "admit:02",
      "admit:03",
    ]);
    expect(result.ideas.map((i) => i.status)).toEqual(["approved", "approved", "approved"]);
    expect(result.sources).toEqual([{ source: "rss", status: "ok", itemsRead: 12 }]);
    expect(result.repeatsDropped).toBe(1);
    expect(result.stopped).toBeUndefined();
  });

  it("does nothing more when the scout finds nothing", async () => {
    const { acts, calls } = fakeActivities([]);
    const result = await researchBrandDay(acts, input);
    expect(calls).toEqual(["scout"]);
    expect(result.ideas).toEqual([]);
  });

  it("drops one idea whose brief failed and carries on with the rest", async () => {
    const ideas = [idea(1), idea(2), idea(3)];
    const { acts, calls } = fakeActivities(ideas, {
      writeBrief: ({ videoId }) =>
        Promise.resolve<BriefResult>(
          videoId === ideas[1]!.videoId
            ? { ok: false, stop: "invalid_output", detail: "no beats" }
            : { ok: true },
        ),
    });
    const result = await researchBrandDay(acts, input);

    expect(calls).toEqual(["scout", "drop:02", "decide:2", "admit:01", "admit:03"]);
    expect(result.ideas.map((i) => [i.topic, i.status])).toEqual([
      ["Story 2", "rejected"],
      ["Our take on Story 1", "approved"],
      ["Our take on Story 3", "approved"],
    ]);
  });

  it("stops and alerts when the day's budget runs out, approving nothing", async () => {
    const { acts, calls } = fakeActivities([idea(1), idea(2)], {
      writeBrief: () =>
        Promise.resolve<BriefResult>({
          ok: false,
          stop: "over_budget",
          detail: "1.5M tokens used",
        }),
    });
    const result = await researchBrandDay(acts, input);

    expect(calls).toEqual(["scout", "alert:analyst"]);
    expect(result.ideas).toEqual([]);
    expect(result.stopped).toEqual({
      stage: "analyst",
      stop: "over_budget",
      detail: "1.5M tokens used",
    });
  });

  it("approves nothing when the editor-in-chief gives no ruling", async () => {
    const { acts, calls } = fakeActivities([idea(1), idea(2)], {
      decideTopics: () =>
        Promise.resolve<DecideResult>({ ok: false, stop: "invalid_output", detail: "bad JSON" }),
    });
    const result = await researchBrandDay(acts, input);

    expect(calls.filter((c) => c.startsWith("admit"))).toEqual([]);
    expect(calls.at(-1)).toBe("alert:editor_in_chief");
    expect(result.stopped?.stage).toBe("editor_in_chief");
  });

  it("leaves an idea the editor did not rule on as a candidate", async () => {
    const ideas = [idea(1), idea(2), idea(3)];
    const { acts, calls } = fakeActivities(ideas, {
      decideTopics: () =>
        Promise.resolve<DecideResult>({ ok: true, decisions: [approve(ideas[2]!)] }),
    });
    const result = await researchBrandDay(acts, input);

    expect(calls.filter((c) => c.startsWith("admit") || c.startsWith("drop"))).toEqual([
      "admit:03",
    ]);
    expect(result.ideas.map((i) => i.candidateId)).toEqual([ideas[2]!.candidateId]);
    expect(result.stopped).toBeUndefined();
  });

  it("admits nothing for an idea the editor ruled on twice in different ways", async () => {
    const ideas = [idea(1), idea(2)];
    const reject: EditorDecision = {
      verdict: "reject",
      candidateId: ideas[0]!.candidateId,
      rejectReason: "not_enough_to_say",
      reason: "Thin story",
    };
    const { acts, calls } = fakeActivities(ideas, {
      decideTopics: () =>
        Promise.resolve<DecideResult>({
          ok: true,
          decisions: [approve(ideas[0]!), approve(ideas[1]!), reject],
        }),
    });
    await researchBrandDay(acts, input);

    expect(calls.filter((c) => c.startsWith("admit") || c.startsWith("drop"))).toEqual([
      "admit:02",
    ]);
  });

  it("lets a failure that might pass on retry propagate, so the runtime retries it", async () => {
    const { acts } = fakeActivities([idea(1)], {
      decideTopics: () => Promise.reject(new Error("agent unavailable")),
    });
    await expect(researchBrandDay(acts, input)).rejects.toThrow("agent unavailable");
  });
});
