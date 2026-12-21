import { redact, type BrandId, type VideoId } from "@studio/core";
import type { Queryable } from "./client";

/** One row per agent attempt, including the ones that never started because of a budget. */

export type AgentRunStatus = "ok" | "schema_error" | "error" | "over_budget";

export interface AgentRunRecord {
  role: string;
  brandId?: BrandId | null;
  videoId?: VideoId | null;
  mode: "live" | "fixture";
  model?: string | null;
  attempt: number;
  status: AgentRunStatus;
  input?: unknown;
  output?: unknown;
  error?: string | null;
  inputTokens: number;
  /** The part of the input read from a prompt cache. */
  cachedInputTokens?: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  startedAt: Date;
}

export interface AgentUsageTotals {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  /** Input plus output. The budgets count this. */
  tokens: number;
  costUsd: number;
  durationMs: number;
}

const jsonOrNull = (value: unknown) => (value === undefined ? null : JSON.stringify(redact(value)));

/** Inputs, outputs and errors are stored with secrets redacted. */
export async function recordAgentRun(db: Queryable, run: AgentRunRecord): Promise<void> {
  await db.query(
    `INSERT INTO agent_runs (role, brand_id, video_id, mode, model, attempt, status, input, output,
                             error, input_tokens, output_tokens, cost_usd, duration_ms, started_at,
                             cached_input_tokens)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15, $16)`,
    [
      run.role,
      run.brandId ?? null,
      run.videoId ?? null,
      run.mode,
      run.model ?? null,
      run.attempt,
      run.status,
      jsonOrNull(run.input),
      jsonOrNull(run.output),
      run.error == null ? null : (redact(run.error) as string),
      Math.round(run.inputTokens),
      Math.round(run.outputTokens),
      run.costUsd,
      Math.round(run.durationMs),
      run.startedAt,
      Math.round(run.cachedInputTokens ?? 0),
    ],
  );
}

interface TotalsRow {
  runs: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  duration_ms: number;
}

const TOTALS = `count(*)::int AS runs,
  coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(cost_usd), 0)::float8 AS cost_usd,
  coalesce(sum(duration_ms), 0)::bigint AS duration_ms`;

function toTotals(row: TotalsRow | undefined): AgentUsageTotals {
  const inputTokens = row?.input_tokens ?? 0;
  const outputTokens = row?.output_tokens ?? 0;
  return {
    runs: row?.runs ?? 0,
    inputTokens,
    outputTokens,
    tokens: inputTokens + outputTokens,
    costUsd: row?.cost_usd ?? 0,
    durationMs: row?.duration_ms ?? 0,
  };
}

export async function sumVideoAgentUsage(
  db: Queryable,
  videoId: VideoId,
): Promise<AgentUsageTotals> {
  const { rows } = await db.query<TotalsRow>(
    `SELECT ${TOTALS} FROM agent_runs WHERE video_id = $1`,
    [videoId],
  );
  return toTotals(rows[0]);
}

/**
 * What counts toward the brand's daily budget from `from` (inclusive) to `to`
 * (exclusive), videos included. A film has a budget of its own, so it is left out.
 */
export async function sumBrandAgentUsage(
  db: Queryable,
  brandId: BrandId,
  range: { from: Date; to: Date },
): Promise<AgentUsageTotals> {
  const { rows } = await db.query<TotalsRow>(
    `SELECT ${TOTALS} FROM agent_runs
      WHERE brand_id = $1 AND started_at >= $2 AND started_at < $3
        AND NOT EXISTS (SELECT 1 FROM videos v JOIN styles s ON s.id = v.style_id
                         WHERE v.id = agent_runs.video_id AND s.spec->>'format' = 'film')`,
    [brandId, range.from, range.to],
  );
  return toTotals(rows[0]);
}

export interface AgentUsageLine extends AgentUsageTotals {
  /** The role, or the video's topic. */
  name: string;
  cachedInputTokens: number;
}

/** A brand's agent usage in a time range, films included, by role or by video, dearest first. */
export async function listAgentUsage(
  db: Queryable,
  brandId: BrandId,
  range: { from: Date; to: Date },
  by: "role" | "video",
): Promise<AgentUsageLine[]> {
  const name = by === "role" ? "r.role" : "coalesce(v.topic, 'Research, before any video')";
  const { rows } = await db.query<TotalsRow & { name: string; cached: number }>(
    `SELECT ${name} AS name, ${TOTALS}, coalesce(sum(cached_input_tokens), 0)::bigint AS cached
       FROM agent_runs r LEFT JOIN videos v ON v.id = r.video_id
      WHERE r.brand_id = $1 AND r.started_at >= $2 AND r.started_at < $3
      GROUP BY ${by === "role" ? "r.role" : "v.id, v.topic"}
      ORDER BY sum(cost_usd) DESC, sum(input_tokens + output_tokens) DESC, 1`,
    [brandId, range.from, range.to],
  );
  return rows.map((row) => ({
    ...toTotals(row),
    name: row.name,
    cachedInputTokens: Number(row.cached),
  }));
}
