import type { BrandId, VideoId } from "@studio/core";
import type { z } from "zod";

/**
 * The contract every agent call goes through. One role per stage, a zod schema
 * for the output, and no access to anything but what the request allows.
 *
 * Two runners implement it: one over the Claude Agent SDK for live runs, and
 * an offline one that replays recordings so the pipeline runs with no key.
 */

export const AGENT_ROLES = [
  "scout",
  "analyst",
  "editor_in_chief",
  "writer",
  "scene_planner",
  "vision_check",
  "packager",
  "reviewer",
  "performance_analyst",
  "film_outliner",
  "claim_checker",
] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/**
 * What an agent may reach beyond its prompt.
 * - none: no tools at all.
 * - web_research: read-only web search and fetch.
 * No role ever gets file, shell or publishing tools.
 */
export type AgentTools = "none" | "web_research";

export interface AgentRequest<T> {
  role: AgentRole;
  /** The output must parse with this schema, or the step is retried. */
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  tools: AgentTools;
  /** Local image files to show the agent, for the frame check and the reviewer. */
  images?: readonly string[];
  /** What the run is charged to. Budgets are per video, or per brand and day when there is no video yet. */
  scope: {
    brandId?: BrandId;
    videoId?: VideoId;
    /** Set for a film: its budget grows with its chapters and is kept apart from the brand's day. */
    chapters?: number;
  };
  /**
   * Names the recording to replay in offline mode, such as a candidate's
   * source item id. It must be stable across runs and safe as a file name.
   */
  fixtureKey: string;
  /** The offline answer when no recording exists. Lets tests and simulations run on any input. */
  offline?: () => T | Promise<T>;
  /**
   * A rule the schema cannot express, such as "do not copy the source's wording".
   * Returns what is wrong, or undefined. A failed check is retried like a schema failure.
   */
  check?: (output: T) => string | undefined;
}

export interface AgentUsage {
  inputTokens: number;
  /** The part of the input read from a prompt cache, when the provider says. */
  cachedInputTokens?: number;
  outputTokens: number;
  costUsd: number;
}

export interface AgentResult<T> {
  output: T;
  usage: AgentUsage;
  durationMs: number;
  /** 1 when the first answer passed the schema. */
  attempts: number;
  /** The model that gave the accepted answer, when the runner knows it. */
  model?: string;
}

export interface AgentRunner {
  readonly mode: "live" | "fixture";
  run<T>(request: AgentRequest<T>): Promise<AgentResult<T>>;
}

/** The agent could not be reached or kept erroring. Reviews fail closed on this. */
export class AgentUnavailableError extends Error {
  constructor(
    readonly role: AgentRole,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`${role} agent unavailable: ${message}`, options);
    this.name = "AgentUnavailableError";
  }
}

/** The agent answered, but never with output that passed its schema. */
export class AgentOutputError extends Error {
  constructor(
    readonly role: AgentRole,
    readonly attempts: number,
    message: string,
  ) {
    super(`${role} agent gave invalid output after ${attempts} attempts: ${message}`);
    this.name = "AgentOutputError";
  }
}

/** The video or the brand's day has used up its token or time budget. */
export class OverBudgetError extends Error {
  constructor(
    readonly role: AgentRole,
    readonly scope: AgentRequest<unknown>["scope"],
    message: string,
  ) {
    super(`${role} agent over budget: ${message}`);
    this.name = "OverBudgetError";
  }
}

export interface BudgetPolicy {
  maxTokensPerVideo: number;
  /** Wall-clock time summed over a video's agent runs. */
  maxMillisPerVideo: number;
  /** For research, which runs before any video exists. */
  maxTokensPerBrandDay: number;
}

export const DEFAULT_BUDGET: BudgetPolicy = {
  maxTokensPerVideo: 600_000,
  maxMillisPerVideo: 30 * 60_000,
  maxTokensPerBrandDay: 1_500_000,
};
