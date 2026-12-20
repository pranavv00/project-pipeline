import type { Platform, VideoId } from "@studio/core";
import type { Queryable } from "./client";
import {
  metricMedian,
  metricNames,
  observations,
  onCheckpoint,
  type LearningScope,
  type MetricName,
  type Observation,
} from "./metrics";

export interface LessonClaim {
  platform: Platform;
  metric: MetricName;
  direction: "grew" | "dropped";
  videoIds: VideoId[];
}
export interface Lesson extends LessonClaim {
  statement: string;
}

/** Restrict claims to reproducible trends in consecutive, complete seven-day results. */
export function performanceTrends(rows: readonly Observation[]): Lesson[] {
  const lessons: Lesson[] = [];
  for (const platform of ["youtube", "instagram"] as const) {
    for (const metric of metricNames) {
      const cohort = rows
        .filter(
          (r) =>
            r.checkpoint === "7d" &&
            r.measured &&
            onCheckpoint(r) &&
            r.platform === platform &&
            r.stats[metric] !== undefined,
        )
        .slice(-10);
      const videoIds = cohort.map((r) => r.videoId);
      if (new Set(videoIds).size < 10) continue;
      const before = metricMedian(cohort.slice(0, 5), metric)!;
      const after = metricMedian(cohort.slice(5), metric)!;
      if (before === after) continue;
      const direction = after > before ? "grew" : "dropped";
      const style = cohort[0]!.style;
      const format =
        style && /^[\w.-]{1,50}$/.test(style) && cohort.every((r) => r.style === style)
          ? ` (${style})`
          : "";
      lessons.push({
        platform,
        metric,
        direction,
        videoIds,
        statement: `On ${platform}${format}, median 7-day ${metric} ${direction} from ${before} to ${after} across two successive groups of five videos.`,
      });
    }
  }
  return lessons;
}

/** Rebuild the claim from stored evidence. No model-authored prose enters trusted notes. */
export async function acceptLesson(
  db: Queryable,
  scope: LearningScope,
  claim: LessonClaim,
  at: Date,
) {
  if (new Set(claim.videoIds).size < 10) return { ok: false, reason: "insufficient" } as const;
  const rows = await observations(db, scope, "7d");
  const lesson = performanceTrends(rows).find(
    (l) =>
      l.platform === claim.platform &&
      l.metric === claim.metric &&
      l.direction === claim.direction &&
      l.videoIds.join() === claim.videoIds.join(),
  );
  if (!lesson || ("statement" in claim && claim.statement !== lesson.statement))
    return { ok: false, reason: "unsupported" } as const;
  const key = [lesson.platform, lesson.metric, ...lesson.videoIds].join("/");
  const path = scope.mode === "live" ? "lessons.md" : "dry_run/lessons.md";
  await db.query(
    `INSERT INTO lessons(brand_id,mode,evidence_key,statement,evidence,evidence_count,status,note_path,created_at)
    SELECT id,$2,$3,$4,$5::jsonb,$6,$7,slug || '/' || $8,$9 FROM brands WHERE id=$1
    ON CONFLICT (brand_id,mode,evidence_key) DO NOTHING`,
    [
      scope.brandId,
      scope.mode,
      key,
      lesson.statement,
      JSON.stringify(lesson),
      lesson.videoIds.length,
      scope.mode === "live" ? "active" : "retired",
      path,
      at,
    ],
  );
  return { ok: true, lesson } as const;
}

/** Return only this mode's lessons in stable order for brain repair and reports. */
export async function learnedLessons(db: Queryable, scope: LearningScope) {
  return (
    await db.query<{ id: string; statement: string; evidence: Lesson; created: Date }>(
      `
    SELECT id,statement,evidence,created_at AS created FROM lessons
    WHERE brand_id=$1 AND mode=$2 AND (mode='dry_run' OR status='active')
    ORDER BY created_at,id`,
      [scope.brandId, scope.mode],
    )
  ).rows;
}
