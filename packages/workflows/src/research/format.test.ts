import { expect, it } from "vitest";
import { ManualClock, FormatBrief } from "@studio/core";
import { allowRehearsalScripts, writeScript } from "@studio/agents";
import { getBrandBySlug, getLatestArtifact, listBrandStyles } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { createRuntime } from "../runtime";
import { createResearchActivities } from "./activities";

it("uses a watched format for a different topic and keeps the reference out of the writer request", async () => {
  const db = await createTestDb();
  try {
    const clock = new ManualClock("2026-12-21T08:00:00Z");
    const rt = await createRuntime({}, { db, clock });
    // A watched format on a different topic has no recorded script; rehearse one.
    allowRehearsalScripts(rt.agents);
    const brand = (await getBrandBySlug(db, "demo"))!;
    const acts = createResearchActivities(rt);
    const { shortlist } = await acts.scout({ brandId: brand.id, day: "2026-12-21" });
    const idea = shortlist[0]!;
    const ref = (
      await db.query<{ id: string }>(
        "SELECT id FROM candidates WHERE source='instagram' AND id<>$1 LIMIT 1",
        [idea.candidateId],
      )
    ).rows[0]!.id;
    const card = {
      hookFirstTwoSeconds: "contrast",
      beats: ["hook", "demo", "reveal"],
      visual: "mixed",
      captions: "labels",
      action: "share",
      likelyDriver: "visible_proof",
      seconds: 22,
      cutsPerMinute: 18,
      wordsPerMinute: null,
    };
    await db.query(
      "UPDATE scout_polls SET watched=1,format_cards=$1::jsonb WHERE source='instagram'",
      [JSON.stringify({ [ref]: card })],
    );
    expect(await acts.writeBrief({ brandId: brand.id, videoId: idea.videoId })).toEqual({
      ok: true,
    });
    const brief = FormatBrief.parse((await getLatestArtifact(db, idea.videoId, "brief"))!.content);
    const style = (await listBrandStyles(db, brand.id)).find((s) => s.slug === brief.styleSlug)!;
    await writeScript(rt.agents, {
      brand,
      style,
      topic: idea.title,
      angle: "A practical test",
      brief,
      lessons: [],
      lead: idea,
    });
    const rows = (
      await db.query<{ role: string; prompt: string }>(
        "SELECT role,input->>'prompt' AS prompt FROM agent_runs WHERE role IN ('analyst','writer')",
      )
    ).rows;
    expect(rows.find((r) => r.role === "analyst")!.prompt).toContain(ref);
    expect(rows.find((r) => r.role === "writer")!.prompt).not.toMatch(
      new RegExp(ref + "|hookFirstTwoSeconds|visible_proof"),
    );
  } finally {
    await db.close();
  }
});
