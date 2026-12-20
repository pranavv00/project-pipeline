import type { BrandId } from "@studio/core";
import type { Queryable } from "./client";

/** The record of each brand's daily research run. */

export interface ResearchRun {
  brandId: BrandId;
  day: string;
  status: "running" | "done";
  /** The run's result as the workflow returned it. Present once the run is done. */
  result: unknown;
  startedAt: Date;
  finishedAt: Date | null;
}

interface Row {
  brand_id: BrandId;
  day: string;
  status: "running" | "done";
  result: unknown;
  started_at: Date;
  finished_at: Date | null;
}

const toRun = (row: Row): ResearchRun => ({
  brandId: row.brand_id,
  day: row.day,
  status: row.status,
  result: row.result,
  startedAt: new Date(row.started_at),
  finishedAt: row.finished_at ? new Date(row.finished_at) : null,
});

/**
 * Claims the day's run for a brand. Returns the row as it now stands: a new
 * `running` row if this call started the run, or the existing row if a run
 * for that day was already started or finished.
 */
export async function startResearchRun(
  db: Queryable,
  brandId: BrandId,
  day: string,
  at?: Date,
): Promise<{ run: ResearchRun; started: boolean }> {
  const inserted = await db.query<Row>(
    `INSERT INTO research_runs (brand_id, day, started_at)
     VALUES ($1, $2, coalesce($3::timestamptz, now()))
     ON CONFLICT (brand_id, day) DO NOTHING
     RETURNING brand_id, day, status, result, started_at, finished_at`,
    [brandId, day, at ?? null],
  );
  if (inserted.rows[0]) return { run: toRun(inserted.rows[0]), started: true };
  const existing = await getResearchRun(db, brandId, day);
  if (!existing) throw new Error(`research run for ${brandId} on ${day} vanished`);
  return { run: existing, started: false };
}

/** Stores the finished run's result. Finishing twice keeps the first result. */
export async function finishResearchRun(
  db: Queryable,
  brandId: BrandId,
  day: string,
  result: unknown,
  at?: Date,
): Promise<void> {
  await db.query(
    `UPDATE research_runs
        SET status = 'done', result = $3::jsonb, finished_at = coalesce($4::timestamptz, now())
      WHERE brand_id = $1 AND day = $2 AND status = 'running'`,
    [brandId, day, JSON.stringify(result), at ?? null],
  );
}

export async function getResearchRun(
  db: Queryable,
  brandId: BrandId,
  day: string,
): Promise<ResearchRun | undefined> {
  const { rows } = await db.query<Row>(
    `SELECT brand_id, day, status, result, started_at, finished_at
       FROM research_runs
      WHERE brand_id = $1 AND day = $2`,
    [brandId, day],
  );
  return rows[0] ? toRun(rows[0]) : undefined;
}
