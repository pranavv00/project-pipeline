import { redact, type AccountId, type BrandId, type VideoId } from "@studio/core";
import type { Queryable } from "./client";

/** Things the operator should see without going looking: a paused account, research that stopped. */

export type AlertLevel = "info" | "warning" | "critical";

export interface NewAlert {
  level: AlertLevel;
  /** A short machine name, such as `account_paused` or `research_stopped`. */
  kind: string;
  message: string;
  brandId?: BrandId;
  accountId?: AccountId;
  videoId?: VideoId;
  payload?: Record<string, unknown>;
  /**
   * While an alert with this key is open, raising it again does nothing.
   * A retried activity therefore alerts once, not once per attempt.
   */
  dedupeKey?: string;
  at?: Date;
}

export interface Alert {
  id: string;
  level: AlertLevel;
  kind: string;
  message: string;
  brandId: string | null;
  accountId: string | null;
  videoId: string | null;
  payload: Record<string, unknown>;
  createdAt: Date;
  acknowledgedAt: Date | null;
}

interface AlertRow {
  id: string;
  level: AlertLevel;
  kind: string;
  message: string;
  brand_id: string | null;
  account_id: string | null;
  video_id: string | null;
  payload: Record<string, unknown>;
  created_at: Date;
  acknowledged_at: Date | null;
}

const COLUMNS =
  "id, level, kind, message, brand_id, account_id, video_id, payload, created_at, acknowledged_at";

function toAlert(row: AlertRow): Alert {
  return {
    id: row.id,
    level: row.level,
    kind: row.kind,
    message: row.message,
    brandId: row.brand_id,
    accountId: row.account_id,
    videoId: row.video_id,
    payload: row.payload,
    createdAt: new Date(row.created_at),
    acknowledgedAt: row.acknowledged_at ? new Date(row.acknowledged_at) : null,
  };
}

/** Returns true if a new alert was stored, false if the same one is already open. */
export async function raiseAlert(db: Queryable, alert: NewAlert): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO alerts (level, kind, message, brand_id, account_id, video_id, payload, dedupe_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, coalesce($9::timestamptz, now()))
     ON CONFLICT (workspace_id, dedupe_key) WHERE acknowledged_at IS NULL DO NOTHING
     RETURNING id`,
    [
      alert.level,
      alert.kind,
      String(redact(alert.message)),
      alert.brandId ?? null,
      alert.accountId ?? null,
      alert.videoId ?? null,
      JSON.stringify(redact(alert.payload ?? {})),
      alert.dedupeKey ?? null,
      alert.at ?? null,
    ],
  );
  return rows.length > 0;
}

/** Alerts the operator has not acknowledged, newest first. */
export async function listOpenAlerts(db: Queryable): Promise<Alert[]> {
  const { rows } = await db.query<AlertRow>(
    `SELECT ${COLUMNS} FROM alerts WHERE acknowledged_at IS NULL ORDER BY created_at DESC, id`,
  );
  return rows.map(toAlert);
}

export async function acknowledgeAlert(db: Queryable, id: string, at?: Date): Promise<void> {
  await db.query(
    "UPDATE alerts SET acknowledged_at = coalesce($2::timestamptz, now()) WHERE id = $1 AND acknowledged_at IS NULL",
    [id, at ?? null],
  );
}
