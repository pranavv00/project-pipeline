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
