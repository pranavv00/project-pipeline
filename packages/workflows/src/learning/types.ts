import type { AccountId, PublishMode, VideoId } from "@studio/core";
import type { DuePost, LearningScope, PostStats } from "@studio/db";

/** Structural subset of createPublisher, so only the publisher ever handles credentials. */
export interface StatsReader {
  mode: PublishMode;
  stats(account: AccountId, post: string): Promise<PostStats>;
}
export type Capture = "stored" | "skipped" | "unavailable" | "auth" | "quota" | "paused";
export interface Analysis {
  accepted: number;
  refused: number;
  stopped: "over_budget" | "invalid_output" | null;
}
export interface LearningActivities {
  due(scope: LearningScope): Promise<DuePost[]>;
  capture(input: LearningScope & { post: DuePost }): Promise<Capture>;
  settle(scope: LearningScope): Promise<VideoId[]>;
  analyze(scope: LearningScope): Promise<Analysis>;
  syncBrain(scope: LearningScope): Promise<number>;
}
