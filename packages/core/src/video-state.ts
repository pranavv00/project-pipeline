import { z } from "zod";

/**
 * The one place that says how a video may move between states.
 *
 * This file is pure. The only code that writes `videos.state` is
 * `applyVideoEvent` in `@studio/db`, and it asks `transition` first.
 */

export const VIDEO_STATES = [
  "candidate",
  "approved",
  "scripted",
  "planned",
  "rendered",
  "packaged",
  "reviewed",
  "scheduled",
  "published",
  "measured",
  "failed",
  "needs_human",
] as const;
export const VideoState = z.enum(VIDEO_STATES);
export type VideoState = z.infer<typeof VideoState>;

/**
 * States where a stage still has work to do, in pipeline order. Each state is
 * the input of one stage: the writer consumes `approved`, the scene planner
 * consumes `scripted`, and so on.
 */
export const ACTIVE_STATES = [
  "candidate",
  "approved",
  "scripted",
  "planned",
  "rendered",
  "packaged",
  "reviewed",
  "scheduled",
] as const;
export const ActiveState = z.enum(ACTIVE_STATES);
export type ActiveState = z.infer<typeof ActiveState>;

export const TERMINAL_STATES = ["measured", "failed"] as const;

export const HOLD_REASONS = [
  /** The brand's autonomy mode asks the operator to approve this step. */
  "awaiting_approval",
  /** The reviewer sent the video back 3 times and it still scores under 4. */
  "review_exhausted",
  "reviewer_unavailable",
  "reviewer_unsure",
  "sensitive_topic",
  "budget_exceeded",
  "stale_topic",
  /** The post was not confirmed public after publishing. */
  "publish_unconfirmed",
  /** A stage kept failing for a reason retries will not fix. */
  "stage_failed",
] as const;
export const HoldReason = z.enum(HOLD_REASONS);
export type HoldReason = z.infer<typeof HoldReason>;

/** How many times the reviewer may send one video back before a human is asked. */
export const MAX_REWORKS = 3;

/**
 * The stage a reviewer can blame, mapped to the state that stage consumes.
 * Sending a video back means putting it in that state so the stage runs again.
 */
export const REWORK_TARGETS = {
  editor_in_chief: "candidate",
  writer: "approved",
  scene_planner: "scripted",
  producer: "planned",
  packager: "rendered",
} as const satisfies Record<string, ActiveState>;
export const ReworkStage = z.enum(
  Object.keys(REWORK_TARGETS) as [keyof typeof REWORK_TARGETS, ...(keyof typeof REWORK_TARGETS)[]],
);
export type ReworkStage = z.infer<typeof ReworkStage>;

/** A video's state plus the two facts the transition rules depend on. */
export type VideoPosition =
  | { state: Exclude<VideoState, "needs_human">; reworkCount: number }
  | { state: "needs_human"; heldFrom: ActiveState; holdReason: HoldReason; reworkCount: number };

export const VideoEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("topic_approved") }),
  z.object({ type: z.literal("script_written") }),
  z.object({ type: z.literal("scenes_planned") }),
  /** The producer's frame check rejected the render; the scene planner goes again. */
  z.object({ type: z.literal("visual_check_failed") }),
  z.object({ type: z.literal("render_completed") }),
  z.object({ type: z.literal("package_built") }),
  z.object({ type: z.literal("review_passed") }),
  z.object({ type: z.literal("review_sent_back"), to: ReworkStage }),
  z.object({ type: z.literal("slot_assigned") }),
  z.object({ type: z.literal("unscheduled") }),
  z.object({ type: z.literal("publish_confirmed") }),
  z.object({ type: z.literal("metrics_collected") }),
  z.object({ type: z.literal("escalated"), reason: HoldReason }),
  z.object({ type: z.literal("human_released"), to: ActiveState }),
  /** Someone said no: the editor-in-chief or the operator. */
  z.object({ type: z.literal("rejected") }),
  /** An error no retry will fix. */
  z.object({ type: z.literal("failed") }),
]);
export type VideoEvent = z.infer<typeof VideoEvent>;
export type VideoEventType = VideoEvent["type"];

export type TransitionResult = { ok: true; next: VideoPosition } | { ok: false; error: string };

type SettledState = Exclude<VideoState, "needs_human">;

/** Events that move a video one fixed step. The other events are handled in `transition`. */
const STEPS: Partial<Record<SettledState, Partial<Record<VideoEventType, SettledState>>>> = {
  candidate: { topic_approved: "approved" },
  approved: { script_written: "scripted" },
  scripted: { scenes_planned: "planned" },
  planned: { render_completed: "rendered", visual_check_failed: "scripted" },
  rendered: { package_built: "packaged" },
  packaged: { review_passed: "reviewed" },
  reviewed: { slot_assigned: "scheduled" },
  scheduled: { publish_confirmed: "published", unscheduled: "reviewed" },
  published: { metrics_collected: "measured" },
};

/**
 * Hold reasons after which the operator may pass a packaged video through the
 * review gate. Each one means a review was completed, so there are scores and
 * reasons to read before deciding.
 *
 * `reviewer_unavailable`, `budget_exceeded` and `stage_failed` are left out on
 * purpose: no review happened, so the operator can run it again, send the
 * video back or reject it, but an approval click cannot stand in for a review.
 */
const REVIEW_GATE_HOLDS: readonly HoldReason[] = [
  "awaiting_approval",
  "review_exhausted",
  "reviewer_unsure",
  "sensitive_topic",
];

export function isActive(state: VideoState): state is ActiveState {
  return (ACTIVE_STATES as readonly string[]).includes(state);
}

export function isTerminal(state: VideoState): boolean {
  return (TERMINAL_STATES as readonly string[]).includes(state);
}

/**
 * Where the operator may release a held video to: the state it was held from
 * (run the stage again), any earlier state (rework), or through the gate that
 * follows it. The topic gate is the operator's editorial call. The review gate
 * opens only when a completed review is there to read.
 */
export function releaseTargets(heldFrom: ActiveState, holdReason: HoldReason): ActiveState[] {
  const targets: ActiveState[] = ACTIVE_STATES.slice(0, ACTIVE_STATES.indexOf(heldFrom) + 1);
  if (heldFrom === "candidate") targets.push("approved");
  if (heldFrom === "packaged" && REVIEW_GATE_HOLDS.includes(holdReason)) targets.push("reviewed");
  return targets;
}

function refuse(pos: VideoPosition, event: VideoEvent, why?: string): TransitionResult {
  const suffix = why ? `: ${why}` : "";
  return { ok: false, error: `cannot apply ${event.type} to a video in ${pos.state}${suffix}` };
}

export function transition(pos: VideoPosition, event: VideoEvent): TransitionResult {
  const { reworkCount } = pos;

  if (pos.state === "needs_human") {
    switch (event.type) {
      case "human_released":
        if (!releaseTargets(pos.heldFrom, pos.holdReason).includes(event.to)) {
          return refuse(
            pos,
            event,
            `held from ${pos.heldFrom} for ${pos.holdReason}, cannot release to ${event.to}`,
          );
        }
        // The operator chose to give it another go, so the reviewer's budget starts over.
        return { ok: true, next: { state: event.to, reworkCount: 0 } };
      case "rejected":
      case "failed":
        return { ok: true, next: { state: "failed", reworkCount } };
      default:
        return refuse(pos, event);
    }
  }

  switch (event.type) {
    case "escalated":
      if (!isActive(pos.state)) return refuse(pos, event);
      return {
        ok: true,
        next: { state: "needs_human", heldFrom: pos.state, holdReason: event.reason, reworkCount },
      };
    case "rejected":
    case "failed":
      if (!isActive(pos.state)) return refuse(pos, event);
      return { ok: true, next: { state: "failed", reworkCount } };
    case "review_sent_back":
      if (pos.state !== "packaged") return refuse(pos, event);
      if (reworkCount >= MAX_REWORKS) {
        return refuse(pos, event, `already sent back ${MAX_REWORKS} times, escalate instead`);
      }
      return { ok: true, next: { state: REWORK_TARGETS[event.to], reworkCount: reworkCount + 1 } };
    case "human_released":
      return refuse(pos, event);
    default: {
      const next = STEPS[pos.state]?.[event.type];
      if (!next) return refuse(pos, event);
      return { ok: true, next: { state: next, reworkCount } };
    }
  }
}
