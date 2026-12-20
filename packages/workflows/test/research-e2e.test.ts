import {
  FakeEmbedder,
  createOfflineRunner,
  fixtureSources,
  type OfflineRunnerOptions,
} from "@studio/agents";
import { FormatBrief, ManualClock, createLogger, loadConfig, type BrandId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getLatestArtifact,
  getVideoPosition,
  listBrandStyles,
  listOpenAlerts,
  listVideos,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime, runResearch, type Runtime } from "../src/index";

/**
 * The whole research stage, offline: recorded sources, the offline agents,
 * the fake embedder and an in-memory database. This is what
 * `pnpm studio research --brand demo` runs.
 */

// The recorded fixtures were captured for this moment; ages and velocities are measured from it.
const NOW = "2026-12-21T08:00:00Z";
const NO_WAIT = { attempts: 3, backoffMs: 0 };

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

function runtime(agents: Partial<OfflineRunnerOptions> = {}): Promise<Runtime> {
  const clock = new ManualClock(NOW);
  return createRuntime(
    {},
    {
      db,
      clock,
      config: loadConfig({}),
      log: createLogger(() => undefined),
      embedder: new FakeEmbedder(),
      sources: fixtureSources(),
      agents: createOfflineRunner({ db, clock, ...agents }),
    },
  );
}

async function setAutonomy(mode: string, brandId: BrandId = DEMO_BRAND_ID) {
  await db.query("UPDATE brands SET autonomy_mode = $2 WHERE id = $1", [brandId, mode]);
}

describe("research for the demo brand", () => {
  it("reads every source, shortlists, briefs and rules, and holds topics for the operator", async () => {
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });

    expect(result.alreadyRan).toBe(false);
    expect(result.sources.map((s) => [s.source, s.status])).toEqual([
      ["youtube_channel", "ok"],
      ["youtube_chart", "ok"],
      ["rss", "ok"],
      ["reddit", "ok"],
      ["hackernews", "ok"],
      ["instagram", "ok"],
    ]);
    expect(result.sources.reduce((sum, s) => sum + s.itemsRead, 0)).toBeGreaterThan(40);

    // The demo brand approves between 3 and 5 topics a day.
    const kept = result.ideas.filter((idea) => idea.status !== "rejected");
    expect(kept.length).toBeGreaterThanOrEqual(3);
    expect(kept.length).toBeLessThanOrEqual(5);
    expect(result.ideas.length).toBe(10);

    // The demo brand is on approve_all, so nothing is approved without the operator.
    for (const idea of kept) {
      expect(["awaiting_operator", "held_sensitive"]).toContain(idea.status);
      expect(await getVideoPosition(db, idea.videoId)).toMatchObject({
        state: "needs_human",
        heldFrom: "candidate",
      });
    }
  });

  it("stores a format brief for every idea, in one of the brand's own styles", async () => {
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });
    const styles = (await listBrandStyles(db, DEMO_BRAND_ID)).map((s) => s.slug);
    for (const idea of result.ideas) {
      const artifact = await getLatestArtifact(db, idea.videoId, "brief");
      const brief = FormatBrief.parse(artifact?.content);
      expect(styles).toContain(brief.styleSlug);
      expect(artifact?.version).toBe(1);
    }
  });

  it("gives every approved topic its own subject: no two are the same story", async () => {
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });
    const kept = result.ideas.filter((idea) => idea.status !== "rejected");
    expect(new Set(kept.map((idea) => idea.topic)).size).toBe(kept.length);
    // An unrelated story must never be thrown out as a repeat of another.
    const falseRepeats = result.ideas.filter((idea) => idea.reason.startsWith("We already have"));
    expect(falseRepeats).toEqual([]);
  });

  it("never approves a banned topic, and sends a sensitive one to the operator", async () => {
    await setAutonomy("automatic");
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });
    for (const idea of result.ideas) {
      const banned = /celebrity|gossip|election|crypto price/i.test(idea.topic);
      if (banned) expect(idea.status, idea.topic).toBe("rejected");
      if (idea.status === "held_sensitive") {
        expect(await getVideoPosition(db, idea.videoId)).toMatchObject({
          state: "needs_human",
          holdReason: "sensitive_topic",
        });
      }
    }
  });

  it("approves on its own when the brand is on automatic", async () => {
    await setAutonomy("automatic");
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });
    const approved = result.ideas.filter((idea) => idea.status === "approved");
    expect(approved.length).toBeGreaterThan(0);
    for (const idea of approved) {
      expect((await getVideoPosition(db, idea.videoId)).state).toBe("approved");
    }
  });

  it("does nothing the second time it runs on the same day", async () => {
    const rt = await runtime();
    const first = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });
    const videosAfterFirst = (await listVideos(db, { brandId: DEMO_BRAND_ID })).length;
    const polls = async () =>
      (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM scout_polls")).rows[0]!.n;
    const pollsAfterFirst = await polls();

    const second = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });
    expect(second.alreadyRan).toBe(true);
    expect(second.ideas).toEqual(first.ideas);
    expect((await listVideos(db, { brandId: DEMO_BRAND_ID })).length).toBe(videosAfterFirst);
    expect(await polls()).toBe(pollsAfterFirst);
  });

  it("rules on the same shortlist when the scout step is retried", async () => {
    // The first editor call fails, so the whole run is retried from a state
    // where the shortlist is already open. It must not move on to a second batch.
    const rt = await runtime({
      script: { editor_in_chief: [{ unavailable: "connection reset" }] },
    });
    await expect(
      runResearch(rt, { brandSlug: "demo", retry: { attempts: 1, backoffMs: 0 } }),
    ).rejects.toThrow(/unavailable/);
    const open = (await listVideos(db, { brandId: DEMO_BRAND_ID, states: ["candidate"] })).map(
      (v) => v.id,
    );
    expect(open).toHaveLength(10);

    const result = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });
    expect(result.ideas.map((idea) => idea.videoId).sort()).toEqual([...open].sort());
  });

  it("approves nothing and tells the operator when the editor's answers never fit the schema", async () => {
    const bad = { output: { decisions: "not a list" } };
    const rt = await runtime({ script: { editor_in_chief: [bad, bad, bad] } });
    const result = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });

    expect(result.stopped).toMatchObject({ stage: "editor_in_chief", stop: "invalid_output" });
    expect(result.ideas).toEqual([]);
    const videos = await listVideos(db, { brandId: DEMO_BRAND_ID });
    expect(videos.every((v) => v.state === "candidate")).toBe(true);
    expect((await listOpenAlerts(db)).map((a) => a.kind)).toContain("research_stopped");
  });

  it("stops before the editor when the day's token budget is spent", async () => {
    const rt = await runtime({
      budget: { maxTokensPerVideo: 600_000, maxMillisPerVideo: 1_800_000, maxTokensPerBrandDay: 1 },
    });
    const result = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });
    expect(result.stopped?.stop).toBe("over_budget");
    expect(result.ideas.filter((idea) => idea.status !== "rejected")).toEqual([]);
  });

  it("does not research a paused brand", async () => {
    await db.query("UPDATE brands SET paused = true WHERE id = $1", [DEMO_BRAND_ID]);
    const result = await runResearch(await runtime(), { brandSlug: "demo", retry: NO_WAIT });
    expect(result.sources).toEqual([]);
    expect(result.ideas).toEqual([]);
  });
});

describe("two brands", () => {
  it("cannot both take the same topic", async () => {
    // A second brand with the same niche and sources as the demo brand.
    const { rows } = await db.query<{ id: BrandId }>(
      `INSERT INTO brands (slug, name, language, autonomy_mode, profile)
       SELECT 'twin', 'Twin', language, 'automatic', profile FROM brands WHERE id = $1
       RETURNING id`,
      [DEMO_BRAND_ID],
    );
    const twin = rows[0]!.id;
    await db.query(
      "INSERT INTO brand_styles (brand_id, style_id) SELECT $1, style_id FROM brand_styles WHERE brand_id = $2",
      [twin, DEMO_BRAND_ID],
    );
    await setAutonomy("automatic");

    const rt = await runtime();
    const demo = await runResearch(rt, { brandSlug: "demo", retry: NO_WAIT });
    const second = await runResearch(rt, { brandSlug: "twin", retry: NO_WAIT });

    const taken = new Set(demo.ideas.filter((i) => i.status !== "rejected").map((i) => i.topic));
    expect(taken.size).toBeGreaterThan(0);
    // The twin sees the same slate, so its editor wants the same top stories.
    // Each one the first brand holds is refused at the lock.
    const refusedAtTheLock = second.ideas.filter((i) => /Another of our brands/.test(i.reason));
    expect(refusedAtTheLock.length).toBeGreaterThan(0);
    expect(refusedAtTheLock.every((i) => i.status === "rejected")).toBe(true);
    const twinKept = second.ideas.filter((i) => i.status !== "rejected").map((i) => i.topic);
    expect(twinKept.filter((topic) => taken.has(topic))).toEqual([]);
  });
});
