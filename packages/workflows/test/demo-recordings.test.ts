import { checkBrief, EditorAnswer, matchBannedTopic } from "@studio/agents";
import { createLogger, FormatBrief, ManualClock } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getBrand,
  getLatestArtifact,
  listBrandStyles,
  listCandidates,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { expect, it } from "vitest";
import { createRuntime, runResearch } from "../src/index";

// Vitest assertions: https://vitest.dev/api/expect.html
it("replays the complete demo slate with original briefs and 3–5 allowed approvals", async () => {
  const db = await createTestDb();
  try {
    // Match the source capture time so that age-adjusted scores are reproducible.
    const clock = new ManualClock("2026-12-21T08:00:00Z");
    const runtime = await createRuntime({}, { db, clock, log: createLogger(() => undefined) });
    const result = await runResearch(runtime, { brandSlug: "demo" });
    expect(result.stopped).toBeUndefined();
    expect(result.sources.every((source) => source.status === "ok")).toBe(true);

    const { rows: runs } = await db.query<{
      role: string;
      model: string | null;
      status: string;
      key: string;
      output: unknown;
    }>("SELECT role, model, status, input->>'fixtureKey' AS key, output FROM agent_runs");
    for (const run of runs) {
      expect([run.model, run.status], `${run.role}/${run.key}`).toEqual(["recording", "ok"]);
    }
    const itemsRead = result.sources.reduce((sum, source) => sum + source.itemsRead, 0);
    expect(runs.filter((run) => run.role === "scout")).toHaveLength(itemsRead);
    expect(runs.filter((run) => run.role === "analyst")).toHaveLength(result.ideas.length);
    const editors = runs.filter((run) => run.role === "editor_in_chief");
    expect(editors).toHaveLength(1);

    const brand = await getBrand(db, DEMO_BRAND_ID);
    if (!brand) throw new Error("Missing demo brand");
    const styles = await listBrandStyles(db, brand.id);
    const candidates = await listCandidates(db, brand.id);
    // Check the recorded answer too, before the workflow can override an unsafe ruling.
    const { decisions } = EditorAnswer.parse(editors[0]?.output);
    const approved = decisions.filter((decision) => decision.verdict === "approve");
    expect(approved.length).toBeGreaterThanOrEqual(3);
    expect(approved.length).toBeLessThanOrEqual(5);
    expect(result.ideas.filter((idea) => idea.status !== "rejected")).toHaveLength(approved.length);

    for (const idea of result.ideas) {
      const item = candidates.find((c) => c.candidateId === idea.candidateId)?.item;
      if (!item) throw new Error(`Missing candidate for ${idea.topic}`);
      const artifact = await getLatestArtifact(db, idea.videoId, "brief");
      const brief = FormatBrief.parse(artifact?.content);
      expect(checkBrief(brief, item, styles), item.title).toBeUndefined();

      const approval = approved.find((decision) => decision.sourceItemId === item.sourceItemId);
      if (!approval) {
        expect(idea.status).toBe("rejected");
        continue;
      }
      const texts = [
        item.title,
        item.summary,
        approval.topic,
        approval.angle,
        idea.topic,
        idea.angle,
      ];
      expect(matchBannedTopic(texts, brand.profile.bannedTopics), item.title).toBeUndefined();
    }
  } finally {
    await db.close();
  }
});
