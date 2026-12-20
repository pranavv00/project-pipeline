import { VideoId } from "@studio/core";
import { reviewDemo, runReview, type ReviewResult } from "@studio/workflows";
import type { Command } from "../command";

function report(r: ReviewResult) {
  const verdict = r.to
    ? "BLOCKED — sent back to " + r.to
    : r.hold
      ? "HELD — " + r.hold
      : r.state === "reviewed"
        ? "PASS"
        : "No review";
  return verdict + " (" + r.state + ") — " + r.detail;
}

export const reviewCommand: Command = {
  name: "review",
  usage: "review --video <id>",
  summary: "Package and independently review a rendered video.",
  options: { video: { type: "string" } },
  async run({ values, rt, out, fail }) {
    const id = VideoId.safeParse(values.video);
    if (!id.success) return fail("review needs --video <id> with a valid video UUID");
    const result = await runReview(rt, id.data);
    out(report(result));
    return result.state === "reviewed" ? 0 : 1;
  },
};

export const reviewDemoCommand: Command = {
  name: "review-demo",
  usage: "review-demo",
  summary: "Block a planted pricing error and review the correction offline.",
  async run({ rt, out }) {
    const { blocked, fixed } = await reviewDemo(rt.clock);
    out("Planted 90% instead of 50% — " + report(blocked));
    out("Restored 50% — " + report(fixed));
    return 0;
  },
};
