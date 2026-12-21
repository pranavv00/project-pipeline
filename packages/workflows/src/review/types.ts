import type { Diagnostics } from "../pipeline/failure";
import type {
  ArtifactId,
  HoldReason,
  ReviewAnswer,
  ReworkStage,
  VideoId,
  VideoState,
} from "@studio/core";

export interface ReviewResult {
  state: VideoState;
  detail: string;
  hold?: HoldReason;
  to?: ReworkStage;
  attempt?: number;
}
export interface ReviewInput {
  videoId: VideoId;
  eventId: number;
}
export interface Packaged extends ReviewInput {
  packageId: ArtifactId;
}
export type Assessment =
  | { answer: ReviewAnswer; sensitive: boolean; reviewer: string; packageHash?: string }
  | ({ hold: HoldReason; detail: string } & Diagnostics);

export interface ReviewActivities {
  buildPackage(
    input: ReviewInput & Diagnostics & { failure?: string },
  ): Promise<Packaged | ReviewResult>;
  assessVideo(input: Packaged): Promise<Assessment>;
  recordAndRoute(input: Packaged, assessment: Assessment): Promise<ReviewResult>;
}
