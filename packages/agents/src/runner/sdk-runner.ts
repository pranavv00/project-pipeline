import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { tmpdir } from "node:os";
import {
  BUILTIN_TOOL_NAMES,
  type Options,
  type SDKMessage,
  type SDKResultMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { systemClock, type Clock } from "@studio/core";
import type { Db } from "@studio/db";
import { z } from "zod";
import {
  errorMessage,
  NO_USAGE,
  retryNote,
  runAttempts,
  type Attempt,
  type Rejection,
} from "./attempts";
import {
  DEFAULT_BUDGET,
  type AgentRequest,
  type AgentRunner,
  type AgentTools,
  type AgentUsage,
  type BudgetPolicy,
} from "./types";

/** The shape of the SDK's `query`, so tests can pass a stub and never reach the API. */
export type QueryFn = (params: {
  prompt: string | AsyncIterable<SDKUserMessage>;
  options?: Options;
}) => AsyncIterable<SDKMessage>;

/** Built-in tool names each allowance turns on. Nothing else is ever reachable. */
export const TOOL_ALLOWANCE: Record<AgentTools, readonly string[]> = {
  none: [],
  web_research: ["WebSearch", "WebFetch"],
};

const MAX_TURNS: Record<AgentTools, number> = { none: 6, web_research: 20 };

export interface LiveRunnerOptions {
  db: Db;
  /** The SDK's `query`. Injected so tests can stub it. */
  query: QueryFn;
  model?: string;
  effort?: Options["effort"];
  clock?: Clock;
  budget?: BudgetPolicy;
  /** Spend cap for a single attempt, enforced by the SDK. */
  maxUsdPerAttempt?: number;
  /** Wall-clock cap for a single attempt. */
  timeoutMs?: number;
  /** Defaults to this process's environment. Filtered before it reaches the SDK. */
  env?: Record<string, string | undefined>;
  /** Working directory for the session. No project settings are read from it either way. */
  cwd?: string;
}

export const DEFAULT_MODEL = "claude-opus-5-6";

/** Runs agents through the Claude Agent SDK. Each attempt is one fresh, single-shot query. */
export function createLiveRunner(
  options: LiveRunnerOptions,
): AgentRunner & { ask: <T>(request: AgentRequest<T>, rejected?: Rejection) => Promise<Attempt> } {
  const model = options.model ?? DEFAULT_MODEL;
  const deps = {
    db: options.db,
    clock: options.clock ?? systemClock,
    budget: options.budget ?? DEFAULT_BUDGET,
    mode: "live" as const,
  };

  async function ask<T>(
    request: AgentRequest<T>,
    rejected: Rejection | undefined,
  ): Promise<Attempt> {
    const text = rejected ? `${request.prompt}\n\n${retryNote(rejected)}` : request.prompt;
    const prompt = request.images?.length ? withImages(text, request.images) : text;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 5 * 60_000);
    // https://code.claude.com/docs/en/agent-sdk/typescript and https://platform.claude.com/docs/en/api/messages/create
    const sdkOptions = buildOptions(request, {
      model,
      abort,
      env: options.env ?? process.env,
      cwd: options.cwd ?? tmpdir(),
      maxUsd: options.maxUsdPerAttempt ?? 2,
    });

    if (options.effort) sdkOptions.effort = options.effort;
    let result: SDKResultMessage | undefined;
    let assistantError: string | undefined;
    let thrown: unknown;
    try {
      for await (const message of options.query({ prompt, options: sdkOptions })) {
        if (message.type === "result") result = message;
        else if (message.type === "assistant" && message.error) assistantError = message.error;
      }
    } catch (err) {
      // A single-shot query throws after yielding an error result, so a result
      // seen before the throw still says what happened.
      thrown = err;
    } finally {
      clearTimeout(timer);
    }
    return toAttempt(result, { model, assistantError, thrown, aborted: abort.signal.aborted });
  }

  return {
    ask,
    mode: "live",
    run: (request) => runAttempts(deps, request, (rejected) => ask(request, rejected)),
  };
}

/** Exported for the test that asserts what the SDK is handed. */
export function buildOptions<T>(
  request: AgentRequest<T>,
  ctx: {
    model: string;
    abort: AbortController;
    env: Record<string, string | undefined>;
    cwd: string;
    maxUsd: number;
  },
): Options {
  const allowed = [...TOOL_ALLOWANCE[request.tools]];
  return {
    model: ctx.model,
    systemPrompt: request.system,
    // `tools` is the base set the model can see; `allowedTools` approves them;
    // `dontAsk` denies anything else instead of prompting.
    tools: allowed,
    allowedTools: allowed,
    disallowedTools: [...BUILTIN_TOOL_NAMES.filter((name) => !allowed.includes(name)), "mcp__*"],
    permissionMode: "dontAsk",
    // Load none of the operator's own Claude Code setup: no settings files,
    // CLAUDE.md, skills, plugins, MCP servers or claude.ai connectors.
    settingSources: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    strictMcpConfig: true,
    persistSession: false,
    maxTurns: MAX_TURNS[request.tools],
    maxBudgetUsd: ctx.maxUsd,
    outputFormat: {
      type: "json_schema",
      schema: z.toJSONSchema(request.schema, {
        target: "draft-07",
        io: "input",
        unrepresentable: "any",
      }),
    },
    env: agentEnv(ctx.env),
    cwd: ctx.cwd,
    abortController: ctx.abort,
  };
}

function agentEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  // Only forward the executable search path and API key. Other ANTHROPIC_*
  // variables can redirect requests or select different credentials.
  return {
    PATH: env.PATH,
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    CLAUDE_AGENT_SDK_CLIENT_APP: "studio-agents/0.0.0",
  };
}

const MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
} as const;

/** Images need the streaming-input form of `query`: one user message with image blocks. */
async function* withImages(text: string, paths: readonly string[]): AsyncGenerator<SDKUserMessage> {
  const images = await Promise.all(
    paths.map(async (path) => {
      const mediaType = MEDIA_TYPES[extname(path).toLowerCase() as keyof typeof MEDIA_TYPES];
      if (!mediaType) throw new Error(`unsupported image type: ${path}`);
      const data = (await readFile(path)).toString("base64");
      return {
        type: "image" as const,
        source: { type: "base64" as const, media_type: mediaType, data },
      };
    }),
  );
  yield {
    type: "user",
    message: { role: "user", content: [...images, { type: "text", text }] },
    parent_tool_use_id: null,
  };
}

function usageOf(result: SDKResultMessage): AgentUsage {
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  // modelUsage covers every model call in the query; `usage` covers only the main loop.
  for (const m of Object.values(result.modelUsage ?? {})) {
    inputTokens += m.inputTokens + m.cacheReadInputTokens + m.cacheCreationInputTokens;
    cachedInputTokens += m.cacheReadInputTokens;
    outputTokens += m.outputTokens;
  }
  return { inputTokens, cachedInputTokens, outputTokens, costUsd: result.total_cost_usd ?? 0 };
}

function toAttempt(
  result: SDKResultMessage | undefined,
  seen: { model: string; assistantError?: string; thrown: unknown; aborted: boolean },
): Attempt {
  const { model } = seen;
  if (!result) {
    const why = seen.aborted ? "timed out" : seen.thrown ? errorMessage(seen.thrown) : "no result";
    return {
      kind: "unavailable",
      message: seen.assistantError ? `${seen.assistantError}: ${why}` : why,
      usage: NO_USAGE,
      model,
      cause: seen.thrown,
    };
  }
  const usage = usageOf(result);
  if (result.subtype === "success") {
    if (result.is_error) {
      return { kind: "unavailable", message: seen.assistantError ?? result.result, usage, model };
    }
    if (result.structured_output === undefined || result.structured_output === null) {
      return {
        kind: "invalid",
        problem: "The answer had no structured output. Answer with the StructuredOutput tool.",
        usage,
        model,
      };
    }
    return { kind: "answer", raw: result.structured_output, usage, model };
  }
  const errors = result.errors.join("; ") || result.subtype;
  switch (result.subtype) {
    case "error_max_structured_output_retries":
    case "error_max_turns":
      return { kind: "invalid", problem: `No valid structured output: ${errors}`, usage, model };
    case "error_max_budget_usd":
      return { kind: "over_budget", message: `attempt spend cap reached: ${errors}`, usage, model };
    default:
      return { kind: "unavailable", message: errors, usage, model };
  }
}
