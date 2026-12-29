import { performance } from "node:perf_hooks";
import type { Clock } from "@studio/core";
import { recordAgentRun, type AgentRunStatus, type Db, type Queryable } from "@studio/db";
import { z } from "zod";
import { lockBudgets, overBudgetReason } from "./budget";
import {
  AgentOutputError,
  AgentUnavailableError,
  OverBudgetError,
  type AgentRequest,
  type AgentResult,
  type AgentUsage,
  type BudgetPolicy,
} from "./types";

/** First answer plus two retries. */
export const MAX_ATTEMPTS = 3;

/** What one attempt produced, before the schema and the check have looked at it. */
export type Attempt =
  | { kind: "answer"; raw: unknown; usage: AgentUsage; model?: string }
  /** The agent ran but gave up on the schema by itself. Retried like a schema failure. */
  | { kind: "invalid"; problem: string; usage: AgentUsage; model?: string }
  | { kind: "unavailable"; message: string; usage: AgentUsage; model?: string; cause?: unknown }
  /** The attempt hit its own spend cap. */
  | { kind: "over_budget"; message: string; usage: AgentUsage; model?: string };

/** Asks the agent once. `feedback` says what was wrong with the previous answer. */
export type Ask = (feedback: string | undefined) => Promise<Attempt>;

export interface AttemptDeps {
  db: Db;
  clock: Clock;
  budget: BudgetPolicy;
  mode: "live" | "fixture";
}

export const NO_USAGE: AgentUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

const addUsage = (a: AgentUsage, b: AgentUsage): AgentUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  cachedInputTokens: (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0),
  outputTokens: a.outputTokens + b.outputTokens,
  costUsd: a.costUsd + b.costUsd,
});

/**
 * The one retry loop both runners share: budget check, ask, validate with the
 * schema and the request's check, log every attempt to `agent_runs`.
 */
export async function runAttempts<T>(
  deps: AttemptDeps,
  request: AgentRequest<T>,
  ask: Ask,
): Promise<AgentResult<T>> {
  const input = {
    system: request.system,
    prompt: request.prompt,
    tools: request.tools,
    images: request.images ?? [],
    fixtureKey: request.fixtureKey,
  };
  const log = (
    tx: Queryable,
    attempt: number,
    status: AgentRunStatus,
    fields: {
      usage?: AgentUsage;
      durationMs?: number;
      model?: string;
      output?: unknown;
      error?: string;
      startedAt: Date;
      feedback?: string;
    },
  ) =>
    recordAgentRun(tx, {
      role: request.role,
      brandId: request.scope.brandId ?? null,
      videoId: request.scope.videoId ?? null,
      mode: deps.mode,
      model: fields.model ?? null,
      attempt,
      status,
      input: { ...input, feedback: fields.feedback },
      output: fields.output,
      error: fields.error ?? null,
      inputTokens: fields.usage?.inputTokens ?? 0,
      cachedInputTokens: fields.usage?.cachedInputTokens,
      outputTokens: fields.usage?.outputTokens ?? 0,
      costUsd: fields.usage?.costUsd ?? 0,
      durationMs: fields.durationMs ?? 0,
      startedAt: fields.startedAt,
    });

  let usage = NO_USAGE;
  let durationMs = 0;
  let feedback: string | undefined;

  async function runOne(
    tx: Queryable,
    attempt: number,
  ): Promise<AgentResult<T> | Error | undefined> {
    // Usage is known only after the call. Hold both locks through the insert,
    // then surface expected failures outside the transaction so their logs survive.
    await lockBudgets(tx, request.scope);
    const startedAt = deps.clock.now();
    const reason = await overBudgetReason(tx, deps.budget, request.scope, startedAt);
    if (reason) {
      await log(tx, attempt, "over_budget", { error: reason, startedAt, feedback });
      return new OverBudgetError(request.role, request.scope, reason);
    }

    const t0 = performance.now();
    let result: Attempt;
    try {
      result = await ask(feedback);
    } catch (err) {
      result = { kind: "unavailable", message: errorMessage(err), usage: NO_USAGE, cause: err };
    }
    const elapsed = performance.now() - t0;
    usage = addUsage(usage, result.usage);
    durationMs += elapsed;
    const common = {
      usage: result.usage,
      durationMs: elapsed,
      model: result.model,
      startedAt,
      feedback,
    };

    if (result.kind === "unavailable") {
      await log(tx, attempt, "error", { ...common, error: result.message });
      return new AgentUnavailableError(request.role, result.message, { cause: result.cause });
    }
    if (result.kind === "over_budget") {
      await log(tx, attempt, "over_budget", { ...common, error: result.message });
      return new OverBudgetError(request.role, request.scope, result.message);
    }
    if (result.kind === "invalid") {
      feedback = result.problem;
      await log(tx, attempt, "schema_error", { ...common, error: feedback });
      return undefined;
    }

    const parsed = request.schema.safeParse(result.raw);
    if (!parsed.success) {
      feedback = `The answer did not match the required JSON schema:\n${z.prettifyError(parsed.error)}`;
      await log(tx, attempt, "schema_error", { ...common, output: result.raw, error: feedback });
      return undefined;
    }
    const problem = request.check?.(parsed.data);
    if (problem) {
      feedback = problem;
      await log(tx, attempt, "schema_error", { ...common, output: result.raw, error: problem });
      return undefined;
    }

    await log(tx, attempt, "ok", { ...common, output: parsed.data });
    return { output: parsed.data, usage, durationMs, attempts: attempt, model: result.model };
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await deps.db.transaction((tx) => runOne(tx, attempt));
    if (result instanceof Error) throw result;
    if (result) return result;
  }
  throw new AgentOutputError(request.role, MAX_ATTEMPTS, feedback ?? "no valid answer");
}

/** Extract a message from any thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The note added to the prompt when a previous answer was rejected. */
export function retryNote(feedback: string): string {
  return `Your previous answer was rejected. Give the whole answer again with this fixed:\n${feedback}`;
}
