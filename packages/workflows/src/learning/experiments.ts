import type { Platform, VideoId } from "@studio/core";
import {
  metricMedian,
  observations,
  onCheckpoint,
  type Db,
  type LearningScope,
  type MetricName,
} from "@studio/db";

export interface ExperimentPlan extends LearningScope {
  platform: Platform;
  variable: "hook_style" | "length" | "thumbnail_style" | "posting_hour";
  metric: MetricName;
  arms: [{ label: string; videos: VideoId[] }, { label: string; videos: VideoId[] }];
}

/** Register the two variants and their assigned videos before observing the outcome. */
export async function startExperiment(db: Db, plan: ExperimentPlan, at: Date) {
  const [a, b] = plan.arms;
  const videos = [...a.videos, ...b.videos];
  if (
    !a.label.trim() ||
    !b.label.trim() ||
    a.label.trim() === b.label.trim() ||
    !a.videos.length ||
    !b.videos.length ||
    new Set(videos).size !== videos.length ||
    videos.length < 10
  )
    return null;
  const result = await db.query<{ id: string }>(
    `
    INSERT INTO learning_experiments(brand_id,mode,platform,variable,metric,arms,started_at)
    SELECT $1,$2,$3,$4,$5,$6::jsonb,$7
    WHERE (SELECT count(*) FROM videos WHERE brand_id=$1 AND id=ANY($8::uuid[]) AND state<>'measured')=$9
    ON CONFLICT DO NOTHING RETURNING id`,
    [
      plan.brandId,
      plan.mode,
      plan.platform,
      plan.variable,
      plan.metric,
      JSON.stringify(plan.arms),
      at,
      videos,
      videos.length,
    ],
  );
  return result.rows[0]?.id ?? null;
}

/** Compare the preassigned arms once every assigned video has settled its seven-day result. */
export async function finishExperiment(db: Db, scope: LearningScope, at: Date) {
  return db.transaction(async (tx) => {
    const plan = (
      await tx.query<ExperimentPlan & { id: string }>(
        `SELECT id,platform,variable,metric,arms FROM learning_experiments
      WHERE brand_id=$1 AND mode=$2 AND finished_at IS NULL FOR UPDATE`,
        [scope.brandId, scope.mode],
      )
    ).rows[0];
    if (!plan) return null;
    const videos = plan.arms.flatMap((a) => a.videos);
    const settled = (await observations(tx, scope, "7d")).filter(
      (r) => r.measured && r.platform === plan.platform && videos.includes(r.videoId),
    );
    // Keep waiting while any assigned video has no settled 7d reading yet.
    if (settled.length !== videos.length) return null;
    // Close as inconclusive rather than deadlocking the slot or mixing late readings with on-time ones.
    const observed = settled.filter((r) => onCheckpoint(r) && r.stats[plan.metric] !== undefined);
    const observedIds = new Set(observed.map((r) => r.videoId));
    const excludedVideos = videos.filter((id) => !observedIds.has(id));
    const arms = plan.arms.map((a) => {
      const sample = observed.filter((r) => a.videos.includes(r.videoId));
      return {
        label: a.label,
        n: sample.length,
        median: metricMedian(sample, plan.metric),
      };
    });
    const incomplete = excludedVideos.length > 0 || observed.length < 10;
    const result = {
      videos,
      arms,
      winner:
        incomplete ||
        arms[0]!.median === null ||
        arms[1]!.median === null ||
        arms[0]!.median === arms[1]!.median
          ? null
          : arms[0]!.median > arms[1]!.median
            ? arms[0]!.label
            : arms[1]!.label,
      ...(incomplete ? { inconclusive: "incomplete_checkpoint" as const, excludedVideos } : {}),
    };
    await tx.query("UPDATE learning_experiments SET result=$2::jsonb,finished_at=$3 WHERE id=$1", [
      plan.id,
      JSON.stringify(result),
      at,
    ]);
    return result;
  });
}
