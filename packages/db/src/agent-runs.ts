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
                             error, input_tokens, output_tokens, cost_usd, duration_ms, started_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15)`,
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

/** Everything charged to the brand from `from` (inclusive) to `to` (exclusive), videos included. */
export async function sumBrandAgentUsage(
  db: Queryable,
  brandId: BrandId,
  range: { from: Date; to: Date },
): Promise<AgentUsageTotals> {
  const { rows } = await db.query<TotalsRow>(
    `SELECT ${TOTALS} FROM agent_runs
      WHERE brand_id = $1 AND started_at >= $2 AND started_at < $3`,
    [brandId, range.from, range.to],
  );
  return toTotals(rows[0]);
}
