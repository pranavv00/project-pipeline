import type { Diagnostics } from "../pipeline/failure";
import type { FrameCheck, VideoId, RenderedVideo } from "@studio/core";

export interface ProductionInput {
  videoId: VideoId;
}
export interface Attempt extends ProductionInput {
  revision: number;
}
export type Problem = FrameCheck["scenes"][number];
export interface Hold extends ProductionInput, Diagnostics {
  reason: "budget_exceeded" | "stage_failed" | "sensitive_topic";
  detail: string;
}
export type Outcome<T = object> = ({ ok: true } & T) | ({ ok: false } & Omit<Hold, "videoId">);
export interface ProductionActivities {
  write(input: ProductionInput): Promise<Outcome>;
  plan(input: Attempt & { problems: Problem[] }): Promise<Outcome>;
  voice(input: ProductionInput): Promise<Outcome>;
  render(input: Attempt): Promise<Outcome<{ files: RenderedVideo[] }>>;
  check(input: Attempt): Promise<Outcome<{ problems: Problem[] }>>;
  replan(input: Attempt & { detail: string }): Promise<void>;
  complete(input: Attempt): Promise<void>;
  hold(input: Hold): Promise<void>;
}
export type ProductionResult =
  | ({ state: "rendered"; files: RenderedVideo[] } & ProductionInput)
  | ({ state: "needs_human" } & Hold);

/** What is still asked of a video since it was last made. */
export interface Asked {
  /** The first attempt that could act on all of it. */
  attempt: number;
  sentBack: boolean;
  /** What the review that sent it back said. A model wrote it, so agents read it as data. */
  review: string;
  /** The operator's latest note, which agents follow. */
  note: string;
  /** Both together, for finding the chapters and scenes they name. */
  detail: string;
}
