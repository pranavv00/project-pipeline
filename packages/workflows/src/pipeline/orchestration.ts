import type { VideoId, VideoState } from "@studio/core";
import type { PublishingResult, WaitUntil } from "../publishing/types";
import { reviewRendered } from "../review/orchestration";
import type { PipelineActivities } from "./activities";

type Stage = "research" | "production" | "packaging" | "review" | "publishing" | "learning";
export interface PipelineResult {
  videoId: VideoId;
  state: VideoState;
  stoppedAt?: Stage;
  reason?: string;
}

function stopStage(from: VideoState, actor: string): Stage {
  if (actor === "publisher" || from === "reviewed" || from === "scheduled") return "publishing";
  if (from === "candidate") return "research";
  if (from === "rendered") return "packaging";
  if (from === "packaged") return "review";
  if (from === "published") return "learning";
  return "production";
}

/** Route from persisted state. Only the delivery binding owns publication timers. */
export async function videoPipeline(
  acts: PipelineActivities,
  videoId: VideoId,
  deliver: (id: VideoId) => Promise<Pick<PublishingResult, "state" | "detail">>,
  wait: WaitUntil,
  report: (line: string) => void = () => {},
): Promise<PipelineResult> {
  let position = await acts.pipelinePosition(videoId);
  for (;;) {
    const { state, from, actor, eventId, detail, reason } = position;
    const stop = (stoppedAt: Stage, why: string): PipelineResult => ({
      videoId,
      state,
      stoppedAt,
      reason: why,
    });
    switch (state) {
      case "measured":
        return detail ? stop("publishing", detail) : { videoId, state };
      case "failed":
      case "needs_human": {
        const stage = stopStage(from, actor);
        return stop(stage, [reason, detail].filter(Boolean).join(" — ") || state);
      }
      case "candidate":
        if (actor !== "reviewer") return stop("research", "Topic requires approval");
        await acts.holdForEditor(videoId, eventId, detail);
        break;
      case "approved":
      case "scripted":
      case "planned":
        report("production");
        await acts.produceStage(videoId);
        break;
      case "rendered":
      case "packaged":
        if (state === "rendered") report("packaging");
        await reviewRendered(
          {
            buildPackage: (input) => acts.buildPackage(input),
            assessVideo: (pkg) => {
              report("review");
              return acts.assessVideo(pkg);
            },
            recordAndRoute: (pkg, assessment) => acts.recordAndRoute(pkg, assessment),
          },
          { videoId, eventId },
        );
        break;
      case "reviewed":
      case "scheduled": {
        report("publishing");
        const result = await deliver(videoId);
        if (result.state === "scheduled" || result.state === "reviewed")
          return {
            videoId,
            state: result.state,
            stoppedAt: "publishing",
            reason: result.detail || "Publishing deferred",
          };
        break;
      }
      case "published": {
        const { now, next } = await acts.nextMeasurement(videoId);
        if (next && next.at > now && !(await wait(next.at, next.at - now, false)))
          return detail
            ? stop("publishing", detail)
            : stop("learning", "Waiting for " + next.checkpoint);
        report("learning " + (next?.checkpoint ?? "settlement"));
        const statuses = await acts.measureStage(videoId);
        position = await acts.pipelinePosition(videoId);
        if (
          position.state === "published" &&
          (!next || (await acts.nextMeasurement(videoId)).next?.at === next.at)
        )
          return position.detail
            ? stop("publishing", position.detail)
            : stop("learning", statuses.join(", ") || "Metrics unavailable");
        continue;
      }
    }
    position = await acts.pipelinePosition(videoId);
    if (position.eventId === eventId) throw new Error("Pipeline made no progress from " + state);
  }
}
