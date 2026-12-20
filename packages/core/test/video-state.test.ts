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

type Settled = Exclude<VideoState, "needs_human">;

const at = (state: Settled, reworkCount = 0, reviewOnFile = false): VideoPosition => ({
  state,
  reworkCount,
  reviewOnFile,
});
const held = (
  heldFrom: ActiveState,
  options: { reason?: HoldReason; reworkCount?: number; reviewOnFile?: boolean } = {},
): VideoPosition => ({
  state: "needs_human",
  heldFrom,
  holdReason: options.reason ?? "awaiting_approval",
  reworkCount: options.reworkCount ?? 0,
  reviewOnFile: options.reviewOnFile ?? false,
});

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
  { type: "review_recorded" },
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

/**
 * Every event except the one that says a review was stored. Exploring with
 * these models a world where the reviewer never ran.
 */
const EVENTS_WITHOUT_A_REVIEW = ALL_EVENTS.filter((event) => event.type !== "review_recorded");

/** Every position reachable from `start` using `events`. */
function explore(start: VideoPosition, events: VideoEvent[]): VideoPosition[] {
  const seen = new Map<string, VideoPosition>();
  const queue = [start];
  while (queue.length > 0) {
    const pos = queue.pop()!;
    const key = JSON.stringify(pos);
    if (seen.has(key)) continue;
    seen.set(key, pos);
    for (const event of events) {
      const r = transition(pos, event);
      if (r.ok) queue.push(r.next);
    }
  }
  return [...seen.values()];
}

const EVERY_POSITION = explore(at("candidate"), ALL_EVENTS);

describe("the happy path", () => {
  it("walks a video from candidate to measured", () => {
    const path: [VideoEvent, VideoState][] = [
      [{ type: "topic_approved" }, "approved"],
      [{ type: "script_written" }, "scripted"],
      [{ type: "scenes_planned" }, "planned"],
      [{ type: "render_completed" }, "rendered"],
      [{ type: "package_built" }, "packaged"],
      [{ type: "review_recorded" }, "packaged"],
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
    expect(transition(at("packaged", 0, true), { type: "slot_assigned" }).ok).toBe(false);
    expect(transition(at("reviewed", 0, true), { type: "publish_confirmed" }).ok).toBe(false);
  });
});

describe("the review gate", () => {
  it("lets nothing reach reviewed, scheduled or published when no review was ever stored", () => {
    // Start from every position a never-reviewed video can be in, and try
    // every event except the one that records a review. Escalating with any
    // reason and releasing to any target are all in play.
    const starts = EVERY_POSITION.filter((pos) => !pos.reviewOnFile);
    expect(starts.length).toBeGreaterThan(50);
    for (const start of starts) {
      for (const pos of explore(start, EVENTS_WITHOUT_A_REVIEW)) {
        expect(["reviewed", "scheduled", "published", "measured"]).not.toContain(pos.state);
      }
    }
  });

  it("is passed by the reviewer only with a review on file", () => {
    expect(transition(at("packaged"), { type: "review_passed" })).toEqual({
      ok: false,
      error: expect.stringContaining("no review is on file") as string,
    });
    expect(apply(at("packaged", 0, true), { type: "review_passed" })).toEqual(
      at("reviewed", 0, true),
    );
  });

  it("requires a review on file and refuses operator approval when the reviewer was unsure", () => {
    const approve: VideoEvent = { type: "human_released", to: "reviewed" };
    for (const reason of HOLD_REASONS) {
      expect(transition(held("packaged", { reason }), approve).ok, reason).toBe(false);
      expect(transition(held("packaged", { reason, reviewOnFile: true }), approve).ok, reason).toBe(
        reason !== "reviewer_unsure",
      );
    }
  });

  it("still lets the operator rerun the review, send the video back or reject it", () => {
    const pos = held("packaged", { reason: "reviewer_unavailable" });
    expect(apply(pos, { type: "human_released", to: "packaged" }).state).toBe("packaged");
    expect(apply(pos, { type: "human_released", to: "approved" }).state).toBe("approved");
    expect(apply(pos, { type: "rejected" }).state).toBe("failed");
  });

  it("cannot be opened by releasing and then escalating again under another reason", () => {
    // The attack: a reviewer that never ran, then a relabelled hold.
    let pos = held("packaged", { reason: "reviewer_unavailable" });
    pos = apply(pos, { type: "human_released", to: "packaged" });
    pos = apply(pos, { type: "escalated", reason: "sensitive_topic" });
    expect(transition(pos, { type: "human_released", to: "reviewed" }).ok).toBe(false);
  });

  it("records a review only while the video is packaged", () => {
    expect(apply(at("packaged"), { type: "review_recorded" })).toEqual(at("packaged", 0, true));
    for (const state of VIDEO_STATES.filter((s) => s !== "packaged" && s !== "needs_human")) {
      expect(transition(at(state), { type: "review_recorded" }).ok, state).toBe(false);
    }
    expect(transition(held("packaged"), { type: "review_recorded" }).ok).toBe(false);
  });

  it("forgets the review when the video gets a new package or goes back to be remade", () => {
    const reviewed = at("packaged", 0, true);
    const sentBack = apply(reviewed, { type: "review_sent_back", to: "packager" });
    expect(sentBack).toEqual(at("rendered", 1, false));
    expect(apply(sentBack, { type: "package_built" })).toEqual(at("packaged", 1, false));

    const heldWithReview = held("packaged", { reason: "review_exhausted", reviewOnFile: true });
    expect(apply(heldWithReview, { type: "human_released", to: "scripted" }).reviewOnFile).toBe(
      false,
    );
    // Releasing to packaged reruns the review of the same package, so the old one still counts.
    expect(apply(heldWithReview, { type: "human_released", to: "packaged" }).reviewOnFile).toBe(
      true,
    );
  });

  it("keeps the review on file once the video is past the gate", () => {
    let pos = apply(at("packaged", 0, true), { type: "review_passed" });
    pos = apply(pos, { type: "slot_assigned" });
    pos = apply(pos, { type: "unscheduled" });
    pos = apply(pos, { type: "escalated", reason: "stale_topic" });
    expect(pos.reviewOnFile).toBe(true);
    expect(apply(pos, { type: "human_released", to: "reviewed" }).reviewOnFile).toBe(true);
  });
});

describe("the review loop", () => {
  it("sends a reviewed video back to the state its stage consumes", () => {
    for (const [stage, state] of Object.entries(REWORK_TARGETS)) {
      const next = apply(at("packaged", 0, true), {
        type: "review_sent_back",
        to: stage as ReworkStage,
      });
      expect(next).toEqual({ state, reworkCount: 1, reviewOnFile: false });
    }
  });

  it("only sends back from packaged, and only with a review on file", () => {
    for (const pos of EVERY_POSITION.filter((p) => p.state !== "packaged")) {
      expect(transition(pos, { type: "review_sent_back", to: "writer" }).ok).toBe(false);
    }
    expect(transition(at("packaged"), { type: "review_sent_back", to: "writer" }).ok).toBe(false);
  });

  it("allows exactly 3 send-backs, then only pass, escalate or fail", () => {
    // The number is written out here on purpose: changing the limit should be a decision.
    expect(MAX_REWORKS).toBe(3);
    let pos = at("packaged", 0, true);
    for (let i = 1; i <= 3; i++) {
      pos = apply(pos, { type: "review_sent_back", to: "packager" });
      expect(pos.reworkCount).toBe(i);
      pos = apply(pos, { type: "package_built" });
      pos = apply(pos, { type: "review_recorded" });
    }
    expect(transition(pos, { type: "review_sent_back", to: "packager" })).toEqual({
      ok: false,
      error: expect.stringContaining("escalate instead") as string,
    });
    expect(apply(pos, { type: "escalated", reason: "review_exhausted" }).state).toBe("needs_human");
    expect(apply(pos, { type: "review_passed" }).state).toBe("reviewed");
  });

  it("keeps the rework count while the video is remade", () => {
    let pos = apply(at("packaged", 0, true), { type: "review_sent_back", to: "writer" });
    for (const type of ["script_written", "scenes_planned", "render_completed", "package_built"]) {
      pos = apply(pos, { type } as VideoEvent);
    }
    expect(pos).toEqual(at("packaged", 1, false));
  });

  it("never lets the rework count pass the limit, on any path", () => {
    for (const pos of EVERY_POSITION) expect(pos.reworkCount).toBeLessThanOrEqual(3);
  });

  it("refuses to act on a rework count that is not a whole number from 0 up", () => {
    for (const reworkCount of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      const pos: VideoPosition = { state: "packaged", reworkCount, reviewOnFile: true };
      for (const event of ALL_EVENTS) expect(transition(pos, event).ok).toBe(false);
    }
  });

  it("lets the frame check send a planned video back to the scene planner", () => {
    expect(apply(at("planned"), { type: "visual_check_failed" })).toEqual(at("scripted"));
  });
});

describe("needs_human", () => {
  it("can be reached from every active state and keeps where from, why, and the facts", () => {
    for (const state of ACTIVE_STATES) {
      for (const reason of HOLD_REASONS) {
        expect(apply(at(state, 2, true), { type: "escalated", reason })).toEqual({
          state: "needs_human",
          heldFrom: state,
          holdReason: reason,
          reworkCount: 2,
          reviewOnFile: true,
        });
      }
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
      if (!allowed) {
        expect(transition(held("packaged", { reviewOnFile: true }), event).ok).toBe(false);
      }
    }
  });

  it("releases to the held state, an earlier state, or through the gate that follows", () => {
    const targets = (heldFrom: ActiveState, reviewOnFile = false) =>
      releaseTargets({ heldFrom, reviewOnFile });
    expect(targets("candidate")).toEqual(["candidate", "approved"]);
    expect(targets("scripted")).toEqual(["candidate", "approved", "scripted"]);
    expect(targets("packaged")).toEqual([
      "candidate",
      "approved",
      "scripted",
      "planned",
      "rendered",
      "packaged",
    ]);
    expect(targets("packaged", true)).toEqual([
      "candidate",
      "approved",
      "scripted",
      "planned",
      "rendered",
      "packaged",
      "reviewed",
    ]);
    expect(targets("scheduled", true)).toContain("reviewed");
  });

  it("never releases forward past work that has not been done", () => {
    for (const heldFrom of ACTIVE_STATES) {
      for (const reviewOnFile of [false, true]) {
        const targets = releaseTargets({ heldFrom, reviewOnFile });
        const furthest = Math.max(...targets.map((t) => ACTIVE_STATES.indexOf(t)));
        // At most one step forward, and only through the two gates.
        const gate = heldFrom === "candidate" || (heldFrom === "packaged" && reviewOnFile);
        expect(furthest).toBe(ACTIVE_STATES.indexOf(heldFrom) + (gate ? 1 : 0));
      }
    }
    expect(transition(held("approved"), { type: "human_released", to: "scripted" }).ok).toBe(false);
    expect(
      transition(held("packaged", { reviewOnFile: true }), {
        type: "human_released",
        to: "scheduled",
      }).ok,
    ).toBe(false);
  });

  it("refuses a release to a state that is not active, even if forced past the types", () => {
    const bad = { type: "human_released", to: "published" } as unknown as VideoEvent;
    for (const from of ACTIVE_STATES) {
      expect(transition(held(from, { reviewOnFile: true }), bad).ok).toBe(false);
    }
  });

  it("resets the rework count when the operator releases", () => {
    expect(
      apply(held("packaged", { reworkCount: 3 }), { type: "human_released", to: "approved" }),
    ).toEqual(at("approved", 0));
  });

  it("is not a way out of a state the video was never held in", () => {
    for (const state of VIDEO_STATES.filter((s) => s !== "needs_human")) {
      expect(transition(at(state, 0, true), { type: "human_released", to: "reviewed" }).ok).toBe(
        false,
      );
    }
  });
});

describe("terminal states", () => {
  it("accept no event at all", () => {
    for (const state of ["measured", "failed"] as const) {
      expect(isTerminal(state)).toBe(true);
      for (const event of ALL_EVENTS) {
        expect(transition(at(state, 0, true), event).ok).toBe(false);
      }
    }
  });

  it("a published video can only be measured", () => {
    const accepted = ALL_EVENTS.filter((event) => transition(at("published", 0, true), event).ok);
    expect(accepted).toEqual([{ type: "metrics_collected" }]);
  });

  it("every active or held video can be rejected or failed", () => {
    for (const pos of EVERY_POSITION) {
      const expected = pos.state !== "published" && !isTerminal(pos.state);
      expect(transition(pos, { type: "rejected" }).ok).toBe(expected);
      expect(transition(pos, { type: "failed" }).ok).toBe(expected);
    }
  });
});

describe("the machine as a whole", () => {
  it("can reach every state from candidate", () => {
    expect(new Set(EVERY_POSITION.map((pos) => pos.state))).toEqual(new Set(VIDEO_STATES));
  });

  it("never leaves a video stuck: every position can still reach a terminal state", () => {
    for (const pos of EVERY_POSITION) {
      const reachable = new Set(explore(pos, ALL_EVENTS).map((p) => p.state));
      expect(reachable.has("measured") || reachable.has("failed")).toBe(true);
    }
  });

  it("only ever has a review on file from packaged onward", () => {
    for (const pos of EVERY_POSITION) {
      if (!pos.reviewOnFile) continue;
      const where = pos.state === "needs_human" ? pos.heldFrom : pos.state;
      expect(["packaged", "reviewed", "scheduled", "published", "measured", "failed"]).toContain(
        where,
      );
    }
  });

  it("every video past the gate has a review on file", () => {
    for (const pos of EVERY_POSITION) {
      const where = pos.state === "needs_human" ? pos.heldFrom : pos.state;
      if (["reviewed", "scheduled", "published", "measured"].includes(where)) {
        expect(pos.reviewOnFile).toBe(true);
      }
    }
  });
});
