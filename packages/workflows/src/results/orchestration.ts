import type { VideoId } from "@studio/core";
import type { LearningScope } from "@studio/db";

export interface VariantPlan extends LearningScope {
  videoId: VideoId;
  platform: "youtube";
  kind: "title" | "cover";
  // Stable hypothesis name. A and B must have the same meaning across videos.
  series: string;
  variants: [string, string];
  minutes: number;
  operatorApproved: true;
}
export interface VariantResult {
  a: number;
  b: number;
  n: number;
  meanDifference: number;
  spread: number | null;
  winner: "A" | "B" | "tie" | null;
}
export type VariantProgress =
  | { status: "waiting"; due: number }
  | { status: "finished"; result: VariantResult }
  | { status: "stopped"; reason: string };
export interface VariantActivities {
  register(plan: VariantPlan): Promise<string | null>;
  advance(id: string): Promise<VariantProgress>;
}

/** Run one paired comparison with an absolute timer supplied by the local or Temporal caller. */
export async function runVariantTest(
  acts: VariantActivities,
  plan: VariantPlan,
  waitUntil: (due: number) => Promise<void>,
): Promise<VariantProgress> {
  const id = await acts.register(plan);
  if (!id) return { status: "stopped", reason: "ineligible or busy" };
  for (;;) {
    const progress = await acts.advance(id);
    if (progress.status !== "waiting") return progress;
    await waitUntil(progress.due);
  }
}
