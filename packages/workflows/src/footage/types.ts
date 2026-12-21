import { z } from "zod";
import {
  AspectRatio,
  Language,
  LookId,
  type HoldReason,
  type RenderedVideo,
  type VideoId,
  type VideoState,
} from "@studio/core";
import type { Diagnostics } from "../pipeline/failure";
import type { Problem } from "../production/types";

/** What the operator asked for at intake, kept in the source_clip artifact's meta. */
export const EditSettings = z.strictObject({
  language: Language,
  look: LookId.nullable(),
  /** The longest edit wanted, or null for the whole cut. */
  lengthMs: z.int().positive().nullable(),
  aspects: z.array(AspectRatio).min(1),
});
export type EditSettings = z.infer<typeof EditSettings>;

export interface FootageInput {
  videoId: VideoId;
}
export interface FootageAttempt extends FootageInput {
  /** 0 the first time; 1 and up after a send-back or a failed frame check. */
  revision: number;
  /** What the reviewer or the frame check said, or null. */
  feedback: string | null;
}
export type FootageHoldReason = Extract<
  HoldReason,
  "stage_failed" | "sensitive_topic" | "operator_correction" | "budget_exceeded"
>;
export interface FootageHold extends FootageInput, Diagnostics {
  reason: FootageHoldReason;
  detail: string;
}
export type FootageOutcome<T = object> =
  ({ ok: true } & T) | ({ ok: false } & Omit<FootageHold, "videoId">);

/** Where the orchestration picks the video up. */
export interface FootageStart {
  state: Extract<VideoState, "approved" | "scripted" | "planned">;
  /** The reviewer's reason when this attempt follows a send-back, else null. */
  feedback: string | null;
  /** A sentence for the operator when only they can fix the video, else null. */
  blocked: string | null;
  /** True when this attempt began with the operator releasing a hold. */
  released: boolean;
}

export interface FootageActivities {
  start(input: FootageInput): Promise<FootageStart>;
  /** approved: cut, verify, frame, transcribe, check coverage and sensitive words; then script_written. */
  prepare(input: FootageInput & { checkSensitive: boolean }): Promise<FootageOutcome>;
  /** scripted (or planned after a send-back): build, store and check the plan; then scenes_planned. */
  plan(input: FootageAttempt): Promise<FootageOutcome>;
  /** planned: render, mix, mux, preflight and check the newest plan's reel. */
  render(input: FootageAttempt): Promise<FootageOutcome<{ files: RenderedVideo[] }>>;
  /** One frame per beat through the frame check. */
  check(input: FootageAttempt): Promise<FootageOutcome<{ problems: Problem[] }>>;
  replan(input: FootageAttempt & { detail: string }): Promise<void>;
  complete(input: FootageAttempt): Promise<void>;
  hold(input: FootageHold): Promise<void>;
}

export type FootageResult =
  | ({ state: "rendered"; files: RenderedVideo[] } & FootageInput)
  | ({ state: "needs_human" } & FootageHold);
