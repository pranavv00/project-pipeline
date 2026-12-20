import type { AccountId, BrandId, Platform, PublishMode } from "@studio/core";
import { raiseAlert } from "./alerts";
import type { Queryable } from "./client";

export interface Account {
  id: AccountId;
  platform: Platform;
  brand_id: BrandId;
  external_id: string | null;
  status: "active" | "disconnected" | "paused" | "auth_error";
  status_reason: string | null;
  mode: PublishMode;
  token_obtained_at: Date | null;
  token_expires_at: Date | null;
  scopes: string[];
  health: Record<string, unknown>;
  last_health_check_at: Date | null;
}

/** Read operational metadata without fetching the encrypted credentials. */
export async function getAccount(db: Queryable, id: AccountId) {
  const row = (
    await db.query<Account>(
      `SELECT id, brand_id, platform, external_id, status, status_reason, mode,
         token_obtained_at, token_expires_at, scopes, health, last_health_check_at
       FROM accounts
       WHERE id = $1`,
      [id],
    )
  ).rows[0];
  if (!row) throw new Error("Unknown account");
  return row;
}

/** Create an offline destination or a disconnected placeholder for OAuth. */
export async function ensureAccount(
  db: Queryable,
  brand: BrandId,
  platform: Platform,
  mode: PublishMode,
) {
  const result = await db.query<{ id: AccountId }>(
    `INSERT INTO accounts (brand_id, platform, mode, status)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (brand_id, platform) DO UPDATE
     SET brand_id = excluded.brand_id
     RETURNING id`,
    [brand, platform, mode, mode === "live" ? "disconnected" : "active"],
  );
  return getAccount(db, result.rows[0]!.id);
}

/** Pause one channel and deduplicate the open incident. */
export async function pauseAccount(db: Queryable, a: Account, reason: string, at: Date) {
  await db.query(
    `UPDATE accounts
     SET status = 'paused', status_reason = $2, updated_at = $3
     WHERE id = $1 AND mode = $4`,
    [a.id, reason, at, a.mode],
  );
  await raiseAlert(db, {
    level: "critical",
    kind: "account_paused",
    accountId: a.id,
    brandId: a.brand_id,
    message: reason,
    at,
    dedupeKey: "paused:" + a.id,
  });
}
