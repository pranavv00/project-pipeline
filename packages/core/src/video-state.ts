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
  /** A filmed video whose words or brand fit only the operator can fix: correct the transcript or bring another clip. */
  "operator_correction",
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

/** The facts the transition rules depend on, beyond the state itself. */
export interface PositionFacts {
  /** How many times the reviewer has sent this video back. A whole number from 0 to MAX_REWORKS. */
  reworkCount: number;
  /**
   * True when a completed review, with scores, is stored for the package the
   * video has now. It is the only thing that opens the review gate. It turns
   * false whenever the video goes back to be remade or gets a new package.
   */
  reviewOnFile: boolean;
}

export type VideoPosition =
  | ({ state: Exclude<VideoState, "needs_human"> } & PositionFacts)
  | ({ state: "needs_human"; heldFrom: ActiveState; holdReason: HoldReason } & PositionFacts);

export type HeldPosition = Extract<VideoPosition, { state: "needs_human" }>;

export const VideoEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("topic_approved") }),
  z.object({ type: z.literal("script_written") }),
  z.object({ type: z.literal("scenes_planned") }),
  /** The producer's frame check rejected the render; the scene planner goes again. */
  z.object({ type: z.literal("visual_check_failed") }),
  z.object({ type: z.literal("render_completed") }),
  z.object({ type: z.literal("package_built") }),
  /**
   * The reviewer finished and its scores are stored. The video does not move;
   * this only records that a review now exists for the current package. The
   * state writer accepts it only if the review row is really there.
   */
  z.object({ type: z.literal("review_recorded") }),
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
  reviewed: { slot_assigned: "scheduled" },
  scheduled: { publish_confirmed: "published", unscheduled: "reviewed" },
  published: { metrics_collected: "measured" },
};

/**
 * States a video is in before it has a package. Entering any of them means the
 * video is being remade, so a review of the old package no longer counts.
 */
const BEFORE_PACKAGE: readonly VideoState[] = [
  "candidate",
  "approved",
  "scripted",
  "planned",
  "rendered",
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
 * follows it.
 *
 * The topic gate is the operator's editorial call. The review gate opens only
 * with a review on file. If the reviewer was unsure or no review exists, the
 * operator can run it again, send the video back or reject it, but an approval
 * click cannot stand in for a review.
 */
export function releaseTargets(
  held: Pick<HeldPosition, "heldFrom" | "reviewOnFile"> & { holdReason?: HoldReason | null },
): ActiveState[] {
  const { heldFrom } = held;
  const targets: ActiveState[] = ACTIVE_STATES.slice(0, ACTIVE_STATES.indexOf(heldFrom) + 1);
  if (heldFrom === "candidate") targets.push("approved");
  if (heldFrom === "packaged" && held.reviewOnFile && held.holdReason !== "reviewer_unsure")
    targets.push("reviewed");
  return targets;
}

function refuse(pos: VideoPosition, event: VideoEvent, why?: string): TransitionResult {
  const suffix = why ? `: ${why}` : "";
  return { ok: false, error: `cannot apply ${event.type} to a video in ${pos.state}${suffix}` };
}

/** The review on file survives a move unless the video is going back to be remade. */
function reviewAfter(pos: VideoPosition, next: VideoState): boolean {
  return BEFORE_PACKAGE.includes(next) ? false : pos.reviewOnFile;
}

const NO_REVIEW = "no review is on file for this package";

export function transition(pos: VideoPosition, event: VideoEvent): TransitionResult {
  const { reworkCount, reviewOnFile } = pos;
  // A count that is not a whole number from 0 up would make the limit below meaningless.
  if (!Number.isInteger(reworkCount) || reworkCount < 0) {
    return refuse(pos, event, `the rework count ${reworkCount} is not valid`);
  }

  if (pos.state === "needs_human") {
    switch (event.type) {
      case "human_released":
        if (!releaseTargets(pos).includes(event.to)) {
          const why =
            pos.heldFrom === "packaged" && event.to === "reviewed"
              ? NO_REVIEW
              : `held from ${pos.heldFrom}, cannot release to ${event.to}`;
          return refuse(pos, event, why);
        }
        // The operator chose to give it another go, so the reviewer's budget starts over.
        return {
          ok: true,
          next: { state: event.to, reworkCount: 0, reviewOnFile: reviewAfter(pos, event.to) },
        };
      case "rejected":
      case "failed":
        return { ok: true, next: { state: "failed", reworkCount, reviewOnFile } };
      default:
        return refuse(pos, event);
    }
  }

  switch (event.type) {
    case "escalated":
      if (!isActive(pos.state)) return refuse(pos, event);
      return {
        ok: true,
        next: {
          state: "needs_human",
          heldFrom: pos.state,
          holdReason: event.reason,
          reworkCount,
          reviewOnFile,
        },
      };
    case "rejected":
    case "failed":
      if (!isActive(pos.state)) return refuse(pos, event);
      return { ok: true, next: { state: "failed", reworkCount, reviewOnFile } };
    case "review_recorded":
      if (pos.state !== "packaged") return refuse(pos, event);
      return { ok: true, next: { state: "packaged", reworkCount, reviewOnFile: true } };
    case "review_passed":
      if (pos.state !== "packaged") return refuse(pos, event);
      if (!reviewOnFile) return refuse(pos, event, NO_REVIEW);
      return { ok: true, next: { state: "reviewed", reworkCount, reviewOnFile } };
    case "review_sent_back":
      if (pos.state !== "packaged") return refuse(pos, event);
      // A send-back is a reviewer's verdict, so it needs a review behind it too.
      if (!reviewOnFile) return refuse(pos, event, NO_REVIEW);
      if (reworkCount >= MAX_REWORKS) {
        return refuse(pos, event, `already sent back ${MAX_REWORKS} times, escalate instead`);
      }
      return {
        ok: true,
        next: {
          state: REWORK_TARGETS[event.to],
          reworkCount: reworkCount + 1,
          reviewOnFile: false,
        },
      };
    case "human_released":
      return refuse(pos, event);
    default: {
      const next = STEPS[pos.state]?.[event.type];
      if (!next) return refuse(pos, event);
      // `rendered` never has a review on file, so a new package starts without one.
      const kept = reviewAfter(pos, next);
      return { ok: true, next: { state: next, reworkCount, reviewOnFile: kept } };
    }
  }
}
