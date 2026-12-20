import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { CandidateId } from "@studio/core";
import { getBrandBySlug, listBrandStyles, type Brand, type Db, type Style } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOfflineRunner,
  decideTopics,
  DEFAULT_FIXTURES_DIR,
  editorFixtureKey,
  fixtureKeyFor,
  offlineBrief,
  rateFit,
  writeFormatBrief,
  type AgentRunner,
  type ShortlistEntry,
} from "../src/index";
import { DEMO_SLATE } from "./demo-slate";

let db: Db;
let brand: Brand;
let styles: Style[];
beforeAll(async () => {
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
  styles = await listBrandStyles(db, brand.id);
});
afterAll(() => db.close());

/** A runner that refuses to fall back to the offline answer, so only recordings can pass. */
function recordingsOnly(): AgentRunner {
  const runner = createOfflineRunner({ db });
  return { mode: runner.mode, run: (request) => runner.run({ ...request, offline: undefined }) };
}

describe("demo recordings", () => {
  it("cover the demo slate for every research role", async () => {
    const files = async (role: string) => (await readdir(join(DEFAULT_FIXTURES_DIR, role))).sort();
    const keys = DEMO_SLATE.map((e) => `${fixtureKeyFor(e.item.sourceItemId)}.json`).sort();
    // The folders also hold the recordings for the real fixture slate, so this
    // checks that these are present, not that nothing else is.
    const has = (wanted: string[]) => expect.arrayContaining(wanted) as unknown;
    expect(await files("scout")).toEqual(has(keys));
    expect(await files("analyst")).toEqual(has(keys.filter((k) => !k.startsWith("r-technology"))));
    expect(await files("editor_in_chief")).toEqual(
      has([`${editorFixtureKey("demo", DEMO_SLATE)}.json`]),
    );
  });

  it("replay through each role's schema and checks, and the editor's guards", async () => {
    const runner = recordingsOnly();
    const candidates = DEMO_SLATE.map((e) => ({
      candidateId: CandidateId.parse(randomUUID()),
      ...e,
    }));

    const fits = await rateFit(runner)(brand, candidates);
    expect(fits.every((f) => f.reason.length > 20)).toBe(true);

    const shortlist: ShortlistEntry[] = [];
    for (const c of candidates) {
      const brief = c.item.sourceItemId.startsWith("r-technology")
        ? offlineBrief(c.item, styles)
        : await writeFormatBrief(runner, { brand, styles, item: c.item });
      shortlist.push({ ...c, brief });
    }

    const decisions = await decideTopics(runner, {
      brand,
      shortlist,
      recentTopics: [],
      lessons: [],
    });
    const byId = (sourceItemId: string) =>
      decisions[shortlist.findIndex((e) => e.item.sourceItemId === sourceItemId)];
    expect(byId("fxTD-kestrel3")).toMatchObject({ verdict: "approve", sensitive: false });
    expect(byId("tc-ec-ai-labels")).toMatchObject({ verdict: "approve", sensitive: true });
    expect(byId("r-technology-1hq7x2")).toMatchObject({
      verdict: "reject",
      rejectReason: "banned_topic",
    });
    expect(decisions.filter((d) => d.verdict === "approve").length).toBeLessThanOrEqual(
      brand.profile.dailyTopics.max,
    );

    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM agent_runs WHERE status <> 'ok'",
    );
    expect(rows[0]!.n).toBe(0);
  });
});
