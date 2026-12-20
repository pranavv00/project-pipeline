import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { systemClock, type Clock } from "@studio/core";
import type { Queryable } from "@studio/db";
import { runAttempts, type Attempt } from "./attempts";
import { isSafeFixtureKey } from "./fixture-key";
import {
  DEFAULT_BUDGET,
  type AgentRequest,
  type AgentRole,
  type AgentRunner,
  type AgentUsage,
  type BudgetPolicy,
} from "./types";

/** `packages/agents/fixtures/agents/<role>/<fixtureKey>.json` */
export const DEFAULT_FIXTURES_DIR = fileURLToPath(
  new URL("../../fixtures/agents", import.meta.url),
);

/** One scripted attempt: an answer (valid or not), or an agent that cannot be reached. */
export type ScriptStep = { output: unknown } | { unavailable: string };

export interface OfflineRunnerOptions {
  db: Queryable;
  clock?: Clock;
  budget?: BudgetPolicy;
  fixturesDir?: string;
  /**
   * Answers to give before any recording, in order, one per attempt, per role.
   * Lets a test script "invalid, then valid" or "unavailable".
   */
  script?: Partial<Record<AgentRole, readonly ScriptStep[]>>;
}

// No model runs offline, so tokens are estimated at four characters each.
// That keeps budgets meaningful in long simulations. Cost stays zero.
const estimate = (text: string) => Math.ceil(text.length / 4);

/** Replays recordings for `AGENT_MODE=fixture`. Calls no API and needs no key. */
export function createOfflineRunner(options: OfflineRunnerOptions): AgentRunner {
  const fixturesDir = options.fixturesDir ?? DEFAULT_FIXTURES_DIR;
  const script = new Map<AgentRole, ScriptStep[]>(
    Object.entries(options.script ?? {}).map(([role, steps]) => [role as AgentRole, [...steps]]),
  );
  const deps = {
    db: options.db,
    clock: options.clock ?? systemClock,
    budget: options.budget ?? DEFAULT_BUDGET,
    mode: "fixture" as const,
  };

  async function answer<T>(request: AgentRequest<T>): Promise<Attempt> {
    const promptTokens = estimate(request.system + request.prompt);
    const usageFor = (output: unknown): AgentUsage => ({
      inputTokens: promptTokens,
      outputTokens: estimate(JSON.stringify(output) ?? ""),
      costUsd: 0,
    });

    const step = script.get(request.role)?.shift();
    if (step) {
      if ("unavailable" in step) {
        return { kind: "unavailable", message: step.unavailable, usage: usageFor("") };
      }
      return { kind: "answer", raw: step.output, usage: usageFor(step.output), model: "script" };
    }

    if (!isSafeFixtureKey(request.fixtureKey)) {
      return {
        kind: "unavailable",
        message: `unsafe fixture key ${JSON.stringify(request.fixtureKey)}`,
        usage: usageFor(""),
      };
    }
    const path = join(fixturesDir, request.role, `${request.fixtureKey}.json`);
    const recorded = await readRecording(path);
    if (recorded !== undefined) {
      return { kind: "answer", raw: recorded, usage: usageFor(recorded), model: "recording" };
    }
    if (request.offline) {
      const output = await request.offline();
      return { kind: "answer", raw: output, usage: usageFor(output), model: "offline" };
    }
    return {
      kind: "unavailable",
      message: `no recording at ${path} and no offline answer`,
      usage: usageFor(""),
    };
  }

  return {
    mode: "fixture",
    run: (request) => runAttempts(deps, request, () => answer(request)),
  };
}

async function readRecording(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // A broken recording is an invalid answer, so the schema rejects it loudly.
    return text;
  }
}
