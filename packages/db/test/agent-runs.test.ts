import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  DOCUMENTARY_STYLE_ID,
  listAgentUsage,
  recordAgentRun,
  sumBrandAgentUsage,
  sumVideoAgentUsage,
  type AgentRunRecord,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

const base: AgentRunRecord = {
  role: "analyst",
  brandId: DEMO_BRAND_ID,
  mode: "fixture",
  attempt: 1,
  status: "ok",
  inputTokens: 100,
  outputTokens: 50,
  costUsd: 0.01,
  durationMs: 1000,
  startedAt: new Date("2026-12-21T10:00:00Z"),
};

describe("agent run log", () => {
  it("sums tokens, cost and time for a video", async () => {
    const videoId = await createVideoAt(db, "approved");
    await recordAgentRun(db, { ...base, videoId });
    await recordAgentRun(db, { ...base, videoId, attempt: 2, status: "schema_error" });
    const totals = await sumVideoAgentUsage(db, videoId);
    expect(totals).toMatchObject({ runs: 2, tokens: 300, durationMs: 2000 });
    expect(totals.costUsd).toBeCloseTo(0.02);
  });

  it("sums a brand's day and leaves out other days", async () => {
    const day = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-11-02T00:00:00Z") };
    await recordAgentRun(db, { ...base, startedAt: new Date("2026-11-01T23:59:00Z") });
    await recordAgentRun(db, { ...base, startedAt: new Date("2026-11-02T00:00:00Z") });
    expect((await sumBrandAgentUsage(db, DEMO_BRAND_ID, day)).tokens).toBe(150);
  });

  it("reports a day by role and by video, and keeps a film out of the brand's budget", async () => {
    const day = { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-10-02T00:00:00Z") };
    const startedAt = new Date("2026-10-01T09:00:00Z");
    const film = await createVideoAt(db, "approved");
    await db.query("UPDATE videos SET style_id = $1 WHERE id = $2", [DOCUMENTARY_STYLE_ID, film]);
    await recordAgentRun(db, { ...base, startedAt });
    await recordAgentRun(db, {
      ...base,
      startedAt,
      videoId: film,
      role: "writer",
      costUsd: 2,
      cachedInputTokens: 80,
    });
    expect(await listAgentUsage(db, DEMO_BRAND_ID, day, "role")).toMatchObject([
      { name: "writer", runs: 1, inputTokens: 100, cachedInputTokens: 80 },
      { name: "analyst", cachedInputTokens: 0 },
    ]);
    expect(await listAgentUsage(db, DEMO_BRAND_ID, day, "video")).toHaveLength(2);
    expect((await sumBrandAgentUsage(db, DEMO_BRAND_ID, day)).tokens).toBe(150);
  });

  it("stores inputs, outputs and errors with secrets redacted", async () => {
    const secret = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
    await recordAgentRun(db, {
      ...base,
      role: "redaction_check",
      input: { prompt: `use ${secret}`, apiKey: "plain" },
      output: { note: `Bearer ${secret}` },
      error: `failed with ${secret}`,
    });
    const { rows } = await db.query<{ input: unknown; output: unknown; error: string }>(
      "SELECT input, output, error FROM agent_runs WHERE role = 'redaction_check'",
    );
    expect(JSON.stringify(rows[0])).not.toContain(secret);
    expect(JSON.stringify(rows[0])).not.toContain("plain");
  });
});
