import { fileURLToPath } from "node:url";
import { VideoId, redact } from "@studio/core";
import { runProduction } from "@studio/workflows";
import type { Command } from "../command";

export const produceCommand: Command = {
  name: "produce",
  usage: 'produce --brand <slug> [--video <id>] [--topic "<text>"]',
  summary: "Turn an approved topic into finished videos.",
  options: { brand: { type: "string" }, video: { type: "string" }, topic: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("produce needs --brand <slug>");
    try {
      const result = await runProduction(rt, {
        brandSlug: values.brand,
        videoId: typeof values.video === "string" ? VideoId.parse(values.video) : undefined,
        topic: typeof values.topic === "string" ? values.topic : undefined,
        onStage: out,
      });
      if (result.state === "needs_human")
        return fail(result.videoId + " needs_human — " + result.detail);
      if (result.state !== "rendered") {
        out(result.videoId + " " + result.state + " — " + result.detail);
        return result.state === "failed" ? 1 : 0;
      }
      for (const file of result.files) {
        const path =
          rt.store.kind === "disk"
            ? fileURLToPath(await rt.store.signedUrl(file.storageKey, 60))
            : file.storageKey;
        out(file.aspect + " " + path);
      }
      return 0;
    } catch (error) {
      return fail(String(redact(error instanceof Error ? error.message : String(error))));
    }
  },
};
