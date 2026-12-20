import { describe, expect, it } from "vitest";
import {
  ACTIVE_STATES,
  HOLD_REASONS,
  MAX_REWORKS,
  REWORK_TARGETS,
  VIDEO_STATES,
  isTerminal,
  releaseTargets,
  transition,
  type ActiveState,
  type HoldReason,
  type ReworkStage,
  type VideoEvent,
  type VideoPosition,
  type VideoState,
} from "../src/video-state";

const at = (state: Exclude<VideoState, "needs_human">, reworkCount = 0): VideoPosition => ({
  state,
  reworkCount,
});
const held = (
  heldFrom: ActiveState,
  reworkCount = 0,
  holdReason: HoldReason = "awaiting_approval",
): VideoPosition => ({ state: "needs_human", heldFrom, holdReason, reworkCount });

function apply(pos: VideoPosition, event: VideoEvent): VideoPosition {
  const result = transition(pos, event);
  if (!result.ok) throw new Error(result.error);
  return result.next;
}

/** Every event the machine knows, with every payload variant. */
const ALL_EVENTS: VideoEvent[] = [
  { type: "topic_approved" },
  { type: "script_written" },
  { type: "scenes_planned" },
  { type: "visual_check_failed" },
  { type: "render_completed" },
  { type: "package_built" },
  { type: "review_passed" },
  ...(Object.keys(REWORK_TARGETS) as ReworkStage[]).map((to): VideoEvent => ({
    type: "review_sent_back",
    to,
  })),
  { type: "slot_assigned" },
  { type: "unscheduled" },
  { type: "publish_confirmed" },
  { type: "metrics_collected" },
  ...HOLD_REASONS.map((reason): VideoEvent => ({ type: "escalated", reason })),
  ...ACTIVE_STATES.map((to): VideoEvent => ({ type: "human_released", to })),
  { type: "rejected" },
  { type: "failed" },
];

const ALL_POSITIONS: VideoPosition[] = [
  ...VIDEO_STATES.filter((s) => s !== "needs_human").map((s) => at(s)),
  ...ACTIVE_STATES.flatMap((s) => HOLD_REASONS.map((reason) => held(s, 0, reason))),
];

describe("the happy path", () => {
  it("walks a video from candidate to measured", () => {
    const path: [VideoEvent, VideoState][] = [
      [{ type: "topic_approved" }, "approved"],
      [{ type: "script_written" }, "scripted"],
      [{ type: "scenes_planned" }, "planned"],
      [{ type: "render_completed" }, "rendered"],
      [{ type: "package_built" }, "packaged"],
      [{ type: "review_passed" }, "reviewed"],
      [{ type: "slot_assigned" }, "scheduled"],
      [{ type: "publish_confirmed" }, "published"],
      [{ type: "metrics_collected" }, "measured"],
    ];
    let pos = at("candidate");
    for (const [event, expected] of path) {
      pos = apply(pos, event);
      expect(pos.state).toBe(expected);
    }
  });

  it("cannot skip a stage", () => {
    expect(transition(at("candidate"), { type: "script_written" }).ok).toBe(false);
    expect(transition(at("approved"), { type: "render_completed" }).ok).toBe(false);
    expect(transition(at("rendered"), { type: "review_passed" }).ok).toBe(false);
    expect(transition(at("packaged"), { type: "slot_assigned" }).ok).toBe(false);
    expect(transition(at("reviewed"), { type: "publish_confirmed" }).ok).toBe(false);
  });

  it("cannot publish a video that has not been reviewed", () => {
    // The only way into `scheduled` is from `reviewed`, and the only ways into
    // `reviewed` are a reviewer pass or the operator's release.
    const intoScheduled = ALL_POSITIONS.flatMap((pos) =>
      ALL_EVENTS.filter((event) => {
        const r = transition(pos, event);
        return r.ok && r.next.state === "scheduled" && pos.state !== "scheduled";
      }).map((event) => `${pos.state}:${event.type}`),
    );
    expect(new Set(intoScheduled)).toEqual(
      new Set(["reviewed:slot_assigned", "needs_human:human_released"]),
    );

    const intoReviewed = ALL_POSITIONS.flatMap((pos) =>
      ALL_EVENTS.filter((event) => {
        const r = transition(pos, event);
        return r.ok && r.next.state === "reviewed" && pos.state !== "reviewed";
      }).map((event) => `${pos.state}:${event.type}`),
    );
    expect(new Set(intoReviewed)).toEqual(
      new Set(["packaged:review_passed", "scheduled:unscheduled", "needs_human:human_released"]),
    );
  });
});

describe("the review loop", () => {
  it("sends a packaged video back to the state its stage consumes", () => {
    for (const [stage, state] of Object.entries(REWORK_TARGETS)) {
      const next = apply(at("packaged"), { type: "review_sent_back", to: stage as ReworkStage });
      expect(next).toEqual({ state, reworkCount: 1 });
    }
  });

  it("only sends back from packaged", () => {
    for (const pos of ALL_POSITIONS.filter((p) => p.state !== "packaged")) {
      expect(transition(pos, { type: "review_sent_back", to: "writer" }).ok).toBe(false);
    }
  });

  it(`refuses a send-back after ${MAX_REWORKS}, so the only moves left are pass, escalate or fail`, () => {
    const exhausted = at("packaged", MAX_REWORKS);
    expect(
      transition(at("packaged", MAX_REWORKS - 1), { type: "review_sent_back", to: "writer" }).ok,
    ).toBe(true);
    expect(transition(exhausted, { type: "review_sent_back", to: "writer" })).toEqual({
      ok: false,
      error: expect.stringContaining("escalate instead") as string,
    });
    expect(apply(exhausted, { type: "escalated", reason: "review_exhausted" }).state).toBe(
      "needs_human",
    );
  });

  it("keeps the rework count while the video is remade", () => {
    let pos = apply(at("packaged"), { type: "review_sent_back", to: "writer" });
    pos = apply(pos, { type: "script_written" });
    pos = apply(pos, { type: "scenes_planned" });
    pos = apply(pos, { type: "render_completed" });
    pos = apply(pos, { type: "package_built" });
    expect(pos).toEqual({ state: "packaged", reworkCount: 1 });
  });

  it("lets the frame check send a planned video back to the scene planner", () => {
    expect(apply(at("planned"), { type: "visual_check_failed" })).toEqual(at("scripted"));
  });
});

describe("needs_human", () => {
  it("can be reached from every active state and remembers where from", () => {
    for (const state of ACTIVE_STATES) {
      expect(apply(at(state, 2), { type: "escalated", reason: "sensitive_topic" })).toEqual({
        state: "needs_human",
        heldFrom: state,
        holdReason: "sensitive_topic",
        reworkCount: 2,
      });
    }
  });

  it("cannot be reached from published, measured or failed", () => {
    for (const state of ["published", "measured", "failed"] as const) {
      expect(transition(at(state), { type: "escalated", reason: "stage_failed" }).ok).toBe(false);
    }
  });

  it("accepts nothing but the operator's release or rejection", () => {
    for (const event of ALL_EVENTS) {
      const allowed = ["human_released", "rejected", "failed"].includes(event.type);
      if (!allowed) expect(transition(held("packaged"), event).ok).toBe(false);
    }
  });

  it("releases to the held state, an earlier state, or through the gate that follows", () => {
    expect(releaseTargets("candidate", "awaiting_approval")).toEqual(["candidate", "approved"]);
    expect(releaseTargets("scripted", "stage_failed")).toEqual([
      "candidate",
      "approved",
      "scripted",
    ]);
    expect(releaseTargets("packaged", "awaiting_approval")).toEqual([
      "candidate",
      "approved",
      "scripted",
      "planned",
      "rendered",
      "packaged",
      "reviewed",
    ]);
    expect(releaseTargets("scheduled", "stale_topic")).toContain("reviewed");
  });

  it("opens the review gate only when a completed review is there to read", () => {
    const approve: VideoEvent = { type: "human_released", to: "reviewed" };
    for (const reason of [
      "awaiting_approval",
      "review_exhausted",
      "reviewer_unsure",
      "sensitive_topic",
    ] as const) {
      expect(transition(held("packaged", 0, reason), approve).ok, reason).toBe(true);
    }
    // Fail closed: with no review, an approval click cannot stand in for one.
    for (const reason of ["reviewer_unavailable", "budget_exceeded", "stage_failed"] as const) {
      const pos = held("packaged", 0, reason);
      expect(transition(pos, approve).ok, reason).toBe(false);
      // The operator can still run the review again, send it back, or reject it.
      expect(transition(pos, { type: "human_released", to: "packaged" }).ok).toBe(true);
      expect(transition(pos, { type: "human_released", to: "approved" }).ok).toBe(true);
      expect(transition(pos, { type: "rejected" }).ok).toBe(true);
    }
  });

  it("gives an unreviewed video no path to scheduled that skips the reviewer", () => {
    // From a hold where no review happened, explore every move except a
    // reviewer pass. Scheduled must stay out of reach.
    for (const reason of ["reviewer_unavailable", "budget_exceeded", "stage_failed"] as const) {
      const seen = new Set<string>();
      const queue: VideoPosition[] = [held("packaged", 0, reason)];
      while (queue.length > 0) {
        const pos = queue.pop()!;
        const key = JSON.stringify(pos);
        if (seen.has(key)) continue;
        seen.add(key);
        expect(pos.state, `${reason} reached ${pos.state}`).not.toBe("scheduled");
        for (const event of ALL_EVENTS) {
          // A reviewer pass is the legitimate way through, and a fresh hold
          // after a completed review is the operator's to approve.
          if (event.type === "review_passed" || event.type === "escalated") continue;
          const r = transition(pos, event);
          if (r.ok) queue.push(r.next);
        }
      }
    }
  });

  it("refuses a release that would skip work", () => {
    expect(transition(held("approved"), { type: "human_released", to: "scripted" }).ok).toBe(false);
    expect(transition(held("candidate"), { type: "human_released", to: "reviewed" }).ok).toBe(
      false,
    );
    expect(transition(held("rendered"), { type: "human_released", to: "reviewed" }).ok).toBe(false);
    expect(transition(held("packaged"), { type: "human_released", to: "scheduled" }).ok).toBe(
      false,
    );
  });

  it("resets the rework count when the operator releases", () => {
    expect(
      apply(held("packaged", MAX_REWORKS), { type: "human_released", to: "approved" }),
    ).toEqual(at("approved", 0));
  });

  it("is not a way out of a state the video was never held in", () => {
    for (const state of VIDEO_STATES.filter((s) => s !== "needs_human")) {
      const pos = at(state);
      expect(transition(pos, { type: "human_released", to: "reviewed" }).ok).toBe(false);
    }
  });
});

describe("terminal states", () => {
  it("accept no event at all", () => {
    for (const state of ["measured", "failed"] as const) {
      expect(isTerminal(state)).toBe(true);
      for (const event of ALL_EVENTS) expect(transition(at(state), event).ok).toBe(false);
    }
  });

  it("a published video can only be measured", () => {
    const accepted = ALL_EVENTS.filter((event) => transition(at("published"), event).ok);
    expect(accepted).toEqual([{ type: "metrics_collected" }]);
  });

  it("every active or held video can be rejected or failed", () => {
    for (const pos of ALL_POSITIONS) {
      const expected = pos.state !== "published" && !isTerminal(pos.state);
      expect(transition(pos, { type: "rejected" }).ok).toBe(expected);
      expect(transition(pos, { type: "failed" }).ok).toBe(expected);
    }
  });
});

describe("the machine as a whole", () => {
  function reachableFrom(start: VideoPosition): Set<VideoState> {
    const seen = new Map<string, VideoPosition>();
    const queue = [start];
    while (queue.length > 0) {
      const pos = queue.pop()!;
      const key = JSON.stringify(pos);
      if (seen.has(key)) continue;
      seen.set(key, pos);
      for (const event of ALL_EVENTS) {
        const r = transition(pos, event);
        if (r.ok) queue.push(r.next);
      }
    }
    return new Set([...seen.values()].map((p) => p.state));
  }

  it("can reach every state from candidate", () => {
    expect(reachableFrom(at("candidate"))).toEqual(new Set(VIDEO_STATES));
  });

  it("never leaves a video stuck: every position can still reach a terminal state", () => {
    for (const pos of ALL_POSITIONS) {
      const reachable = reachableFrom(pos);
      expect(reachable.has("measured") || reachable.has("failed")).toBe(true);
    }
  });

  it("never lets the rework count pass the limit", () => {
    const seen = new Set<string>();
    const queue: VideoPosition[] = [at("candidate")];
    while (queue.length > 0) {
      const pos = queue.pop()!;
      const key = JSON.stringify(pos);
      if (seen.has(key)) continue;
      seen.add(key);
      expect(pos.reworkCount).toBeLessThanOrEqual(MAX_REWORKS);
      for (const event of ALL_EVENTS) {
        const r = transition(pos, event);
        if (r.ok) queue.push(r.next);
      }
    }
  });
});
