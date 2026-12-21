import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { getBrand, getVideo, getVideoOrigin } from "@studio/db";
import { VideoId } from "@studio/core";
import { checkStorage, failure, NO_OFFLINE_SCRIPT, runProduction } from "@studio/workflows";
import type { Command, CommandContext } from "../command";
import { explainFailure } from "./review";

/** "2 min 05 s" or "48 s". */
export function elapsed(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

/** Run or resume one production and report its files. Shared by `produce` and `film`. */
export async function produceVideoCommand(
  name: string,
  { values, rt, out, fail }: CommandContext,
  production: Pick<Parameters<typeof runProduction>[1], "styleSlug" | "film"> = {},
): Promise<number> {
  const video = VideoId.safeParse(values.video);
  if (values.video !== undefined && !video.success)
    return fail(name + " needs --video <id> with a valid video UUID");
  const current = video.success ? await getVideo(rt.db, video.data) : undefined;
  if (current && (await getVideoOrigin(rt.db, current.id)) === "footage")
    return fail(
      `Video ${current.id} was made from a clip. Use pnpm studio edit --video ${current.id}.`,
    );
  const owner = current && (await getBrand(rt.db, current.brandId))?.slug;
  const brandSlug = typeof values.brand === "string" ? values.brand : owner;
  if (!brandSlug) return fail(name + " needs --brand <slug> or --video <id>");
  const started = performance.now();
  const took = () => out("Took " + elapsed(performance.now() - started));
  try {
    if (
      current &&
      ["needs_human", "failed"].includes(current.state) &&
      values.topic === undefined
    ) {
      if (owner !== brandSlug) return fail("No matching video for " + brandSlug);
      if (values.verbose) await explainFailure(rt, current.id, out);
      return fail(
        current.id +
          " " +
          current.state +
          " — " +
          (current.stateDetail ?? current.holdReason ?? current.state),
      );
    }
    if (current?.state !== "rendered") await checkStorage(rt);
    const result = await runProduction(rt, {
      ...production,
      brandSlug,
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
    const problem = failure(error);
    if (values.verbose && problem.stack) out(problem.stack);
    return fail(problem.detail);
  }
}

export const produceCommand: Command = {
  name: "produce",
  usage: 'produce --brand <slug> [--topic "<text>"] | produce --video <id> [--brand <slug>]',
  summary: "Turn an approved topic into finished videos.",
  options: { brand: { type: "string" }, video: { type: "string" }, topic: { type: "string" } },
  run: (ctx) => produceVideoCommand("produce", ctx),
};
