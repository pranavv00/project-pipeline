import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { VideoId, redact } from "@studio/core";
import { NO_OFFLINE_SCRIPT, runProduction } from "@studio/workflows";
import type { Command } from "../command";
import { explainFailure } from "./review";

/** "2 min 05 s" or "48 s". */
export function elapsed(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

export const produceCommand: Command = {
  name: "produce",
  usage: 'produce --brand <slug> [--video <id>] [--topic "<text>"]',
  summary: "Turn an approved topic into finished videos.",
  options: { brand: { type: "string" }, video: { type: "string" }, topic: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("produce needs --brand <slug>");
    const video = VideoId.safeParse(values.video);
    if (values.video !== undefined && !video.success)
      return fail("produce needs --video <id> with a valid video UUID");
    const started = performance.now();
    const took = () => out("Took " + elapsed(performance.now() - started));
    try {
      const result = await runProduction(rt, {
        brandSlug: values.brand,
        videoId: video.success ? video.data : undefined,
        topic: typeof values.topic === "string" ? values.topic : undefined,
        onStage: out,
      });
      if (result.state === "needs_human") {
        took();
        if (result.detail.includes(NO_OFFLINE_SCRIPT))
          out(
            "Offline, a video is only made for a topic with a recorded writer answer. This one has none, so it stopped before any rendering.",
          );
        if (values.verbose) await explainFailure(rt, result.videoId, out);
        return fail(result.videoId + " needs_human — " + result.detail);
      }
      if (result.state !== "rendered") {
        out(result.videoId + " " + result.state + " — " + result.detail);
        took();
        return result.state === "failed" ? 1 : 0;
      }
      for (const file of result.files) {
        const path =
          rt.store.kind === "disk"
            ? fileURLToPath(await rt.store.signedUrl(file.storageKey, 60))
            : file.storageKey;
        out(file.aspect + " " + path);
      }
      took();
      return 0;
    } catch (error) {
      if (values.verbose && error instanceof Error && error.stack) out(String(redact(error.stack)));
      return fail(String(redact(error instanceof Error ? error.message : String(error))));
    }
  },
};
