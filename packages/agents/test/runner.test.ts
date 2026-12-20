import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { DEMO_BRAND_ID, recordAgentRun, type Db } from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AgentOutputError,
  AgentUnavailableError,
  createLiveRunner,
  createOfflineRunner,
  fixtureKeyFor,
  OverBudgetError,
  type AgentRequest,
  type QueryFn,
} from "../src/index";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

const Answer = z.object({ score: z.number().min(0).max(10) });

function request(
  overrides: Partial<AgentRequest<z.infer<typeof Answer>>> = {},
): AgentRequest<z.infer<typeof Answer>> {
  return {
    role: "scout",
    schema: Answer,
    system: "Score it.",
    prompt: "Score this.",
    tools: "none",
    scope: { brandId: DEMO_BRAND_ID },
    fixtureKey: "no-such-recording",
    ...overrides,
  };
}

async function runsFor(fixtureKey: string) {
  const { rows } = await db.query<{ status: string; attempt: number; mode: string }>(
    `SELECT status, attempt, mode FROM agent_runs WHERE input->>'fixtureKey' = $1 ORDER BY attempt, started_at`,
    [fixtureKey],
  );
  return rows;
}

describe("offline runner", () => {
  it("retries output that fails its schema, then accepts a valid answer", async () => {
    const runner = createOfflineRunner({
      db,
      script: { scout: [{ output: { score: 42 } }, { output: { score: 7 } }] },
    });
    const result = await runner.run(request({ fixtureKey: "retry-then-valid" }));
    expect(result.output).toEqual({ score: 7 });
    expect(result.attempts).toBe(2);
    expect(await runsFor("retry-then-valid")).toEqual([
      { status: "schema_error", attempt: 1, mode: "fixture" },
      { status: "ok", attempt: 2, mode: "fixture" },
    ]);
  });

  it("rejects with AgentOutputError after the last attempt", async () => {
    const bad = { output: { score: "high" } };
    const runner = createOfflineRunner({ db, script: { scout: [bad, bad, bad] } });
    await expect(runner.run(request({ fixtureKey: "always-invalid" }))).rejects.toBeInstanceOf(
      AgentOutputError,
    );
    expect((await runsFor("always-invalid")).map((r) => r.status)).toEqual([
      "schema_error",
      "schema_error",
      "schema_error",
    ]);
  });

  it("retries an answer that fails the request's check", async () => {
    const runner = createOfflineRunner({
      db,
      script: { scout: [{ output: { score: 1 } }, { output: { score: 9 } }] },
    });
    const result = await runner.run(
      request({
        fixtureKey: "check",
        check: (o) => (o.score < 5 ? "score must be at least 5" : undefined),
      }),
    );
    expect(result).toMatchObject({ output: { score: 9 }, attempts: 2 });
  });

  it("surfaces an unavailable agent as AgentUnavailableError and logs it", async () => {
    const runner = createOfflineRunner({
      db,
      script: { scout: [{ unavailable: "connection refused" }] },
    });
    await expect(runner.run(request({ fixtureKey: "down" }))).rejects.toBeInstanceOf(
      AgentUnavailableError,
    );
    expect(await runsFor("down")).toEqual([{ status: "error", attempt: 1, mode: "fixture" }]);
  });

  it("is unavailable with neither a recording nor an offline answer", async () => {
    const runner = createOfflineRunner({ db });
    await expect(runner.run(request())).rejects.toBeInstanceOf(AgentUnavailableError);
  });

  it("replays a recording before the offline answer, validated by the same schema", async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-fixtures-"));
    await mkdir(join(dir, "scout"));
    await writeFile(join(dir, "scout", "rec-1.json"), JSON.stringify({ score: 3 }));
    const runner = createOfflineRunner({ db, fixturesDir: dir });
    const offline = () => ({ score: 8 });
    expect((await runner.run(request({ fixtureKey: "rec-1", offline }))).output).toEqual({
      score: 3,
    });
    expect((await runner.run(request({ fixtureKey: "rec-2", offline }))).output).toEqual({
      score: 8,
    });
  });

  it("turns any source item id into a safe, distinct key", () => {
    expect(fixtureKeyFor("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    const a = fixtureKeyFor("https://example.com/a?id=1");
    const b = fixtureKeyFor("https://example.com/a?id=2");
    expect(a).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(a).not.toBe(b);
    expect(fixtureKeyFor("../../etc/passwd")).not.toContain("/");
  });
});

describe("budgets", () => {
  const big = {
    role: "writer",
    mode: "fixture" as const,
    attempt: 1,
    status: "ok" as const,
    outputTokens: 0,
    costUsd: 0,
    startedAt: new Date(),
  };

  it("stop a video over its token budget before the run starts, and log it", async () => {
    const videoId = await createVideoAt(db, "approved");
    await recordAgentRun(db, { ...big, videoId, inputTokens: 600_000, durationMs: 0 });
    const runner = createOfflineRunner({ db, script: { scout: [{ output: { score: 1 } }] } });
    await expect(
      runner.run(request({ fixtureKey: "video-over", scope: { videoId } })),
    ).rejects.toBeInstanceOf(OverBudgetError);
    expect(await runsFor("video-over")).toEqual([
      { status: "over_budget", attempt: 1, mode: "fixture" },
    ]);
  });

  it("stop a video over its time budget", async () => {
    const videoId = await createVideoAt(db, "approved");
    await recordAgentRun(db, { ...big, videoId, inputTokens: 0, durationMs: 31 * 60_000 });
    const runner = createOfflineRunner({ db });
    await expect(
      runner.run(request({ scope: { videoId }, offline: () => ({ score: 1 }) })),
    ).rejects.toBeInstanceOf(OverBudgetError);
  });

  it("stop a brand over its daily token budget, in the live runner too", async () => {
    const brandDb = await createTestDb();
    try {
      await recordAgentRun(brandDb, {
        ...big,
        brandId: DEMO_BRAND_ID,
        inputTokens: 1_500_000,
        durationMs: 0,
      });
      let called = false;
      const stub = stubQuery([result({ structured_output: { score: 4 } })]);
      const live = createLiveRunner({
        db: brandDb,
        query: (params) => {
          called = true;
          return stub.query(params);
        },
      });
      await expect(live.run(request())).rejects.toBeInstanceOf(OverBudgetError);
      expect(called).toBe(false);
    } finally {
      await brandDb.close();
    }
  });
});

// ---------------------------------------------------------------- live runner over a stubbed SDK

function result(fields: Record<string, unknown>): SDKMessage {
  return {
    type: "result",
    subtype: "success",
    is_error: false,
    result: "",
    total_cost_usd: 0.002,
    modelUsage: {
      "claude-opus-5-5": {
        inputTokens: 100,
        outputTokens: 20,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUSD: 0.002,
      },
    },
    errors: [],
    ...fields,
  } as unknown as SDKMessage;
}

/** A stand-in for the SDK's query that records what it was handed. */
function stubQuery(...replies: (SDKMessage[] | Error)[]) {
  const calls: { prompt: unknown; options: Options }[] = [];
  const query: QueryFn = ({ prompt, options }) => {
    calls.push({ prompt, options: options! });
    const reply = replies.shift() ?? new Error("no more stub replies");
    return (async function* () {
      // Like the real SDK, messages arrive asynchronously.
      await Promise.resolve();
      if (reply instanceof Error) throw reply;
      yield* reply;
    })();
  };
  return { query, calls };
}

describe("live runner", () => {
  it("gives a tools-none role no tool at all and loads none of the user's setup", async () => {
    const { query, calls } = stubQuery([result({ structured_output: { score: 4 } })]);
    const env = {
      PATH: "/bin",
      HOME: "/home/x",
      ANTHROPIC_API_KEY: "sk-test",
      YOUTUBE_REFRESH_TOKEN: "1//secret",
    };
    await createLiveRunner({ db, query, env }).run(request());
    const options = calls[0]!.options;
    expect(options.tools).toEqual([]);
    expect(options.allowedTools).toEqual([]);
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining([
        "Bash",
        "Read",
        "Write",
        "Edit",
        "WebFetch",
        "WebSearch",
        "Agent",
        "Skill",
        "mcp__*",
      ]),
    );
    expect(options.permissionMode).toBe("dontAsk");
    expect(options.settingSources).toEqual([]);
    expect(options.skills).toEqual([]);
    expect(options.plugins).toEqual([]);
    expect(options.mcpServers).toEqual({});
    expect(options.strictMcpConfig).toBe(true);
    expect(options.persistSession).toBe(false);
    expect(options.outputFormat?.type).toBe("json_schema");
    expect(options.env).not.toHaveProperty("YOUTUBE_REFRESH_TOKEN");
    expect(options.env).toMatchObject({
      ANTHROPIC_API_KEY: "sk-test",
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    });
  });

  it("gives a web-research role read-only web search and fetch and nothing else", async () => {
    const { query, calls } = stubQuery([result({ structured_output: { score: 4 } })]);
    await createLiveRunner({ db, query }).run(request({ tools: "web_research" }));
    const options = calls[0]!.options;
    expect(options.tools).toEqual(["WebSearch", "WebFetch"]);
    expect(options.allowedTools).toEqual(["WebSearch", "WebFetch"]);
    expect(options.disallowedTools).not.toContain("WebFetch");
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining(["Bash", "Write", "Edit", "Read", "mcp__*"]),
    );
  });

  it("retries a schema failure with the problem in the prompt, and logs tokens and cost", async () => {
    const { query, calls } = stubQuery(
      [result({ structured_output: { score: 99 } })],
      [result({ structured_output: { score: 5 } })],
    );
    const out = await createLiveRunner({ db, query }).run(request({ fixtureKey: "live-retry" }));
    expect(out).toMatchObject({ output: { score: 5 }, attempts: 2 });
    expect(String(calls[1]!.prompt)).toContain("previous answer was rejected");
    const { rows } = await db.query<{
      status: string;
      input_tokens: number;
      cost_usd: number;
      mode: string;
    }>(
      "SELECT status, input_tokens, cost_usd, mode FROM agent_runs WHERE input->>'fixtureKey' = 'live-retry' ORDER BY attempt",
    );
    expect(rows).toEqual([
      { status: "schema_error", input_tokens: 100, cost_usd: 0.002, mode: "live" },
      { status: "ok", input_tokens: 100, cost_usd: 0.002, mode: "live" },
    ]);
  });

  it("turns a connection failure into AgentUnavailableError", async () => {
    const { query } = stubQuery(new Error("ECONNREFUSED"));
    await expect(createLiveRunner({ db, query }).run(request())).rejects.toBeInstanceOf(
      AgentUnavailableError,
    );
  });

  it("turns an API error result into AgentUnavailableError", async () => {
    const { query } = stubQuery([
      { type: "assistant", error: "rate_limit", message: { content: [] } } as unknown as SDKMessage,
      result({ is_error: true, result: "API Error: 429" }),
    ]);
    await expect(createLiveRunner({ db, query }).run(request())).rejects.toBeInstanceOf(
      AgentUnavailableError,
    );
  });

  it("sends images as base64 blocks in one user message", async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-img-"));
    const png = join(dir, "frame.png");
    await writeFile(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const { query, calls } = stubQuery([result({ structured_output: { score: 4 } })]);
    await createLiveRunner({ db, query }).run(request({ images: [png] }));
    const messages = [];
    for await (const m of calls[0]!.prompt as AsyncIterable<{
      message: { content: { type: string }[] };
    }>) {
      messages.push(m);
    }
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message.content.map((b) => b.type)).toEqual(["image", "text"]);
  });
});
