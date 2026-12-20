import type { VideoId } from "@studio/core";
import { withRetries } from "../local";
import { runPublishing } from "../publishing/local";
import type { WaitUntil } from "../publishing/types";
import type { Runtime } from "../runtime";
import { pipelineActivities, type PipelineOptions } from "./activities";
import { videoPipeline, type PipelineResult } from "./orchestration";

const running = new Map<VideoId, Promise<PipelineResult>>();

/** Join duplicate triggers in this process and use the runtime clock for every stage. */
export function runPipeline(
  rt: Runtime,
  id: VideoId,
  options: PipelineOptions & { wait?: WaitUntil; onStage?: (line: string) => void } = {},
) {
  const open = running.get(id);
  if (open) return open;
  const wait: WaitUntil =
    options.wait ??
    (async (_at, delay) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return true;
    });
  const task = videoPipeline(
    withRetries(pipelineActivities(rt, options)),
    id,
    async (video) => {
      const result = await runPublishing(rt, video, wait);
      return result.paused && result.state === "scheduled"
        ? { ...result, detail: "Publishing paused by kill switch" }
        : result;
    },
    wait,
    options.onStage,
  ).finally(() => running.delete(id));
  running.set(id, task);
  return task;
}
