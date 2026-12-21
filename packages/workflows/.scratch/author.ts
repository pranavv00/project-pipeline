import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkSceneText,
  createOfflineRunner,
  DEFAULT_FIXTURES_DIR,
  planScenes,
  writeScript,
  writerFixtureKey,
} from "@studio/agents";
import {
  estimateDurationSec,
  FormatBrief,
  ManualClock,
  RENDER_FPS,
  RenderInput,
  ReviewAnswer,
  Script,
  timeScenes,
} from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { getBrand, getLatestArtifact, getVideo, listBrandStyles, listCandidates } from "@studio/db";
import { DiskStore } from "@studio/storage";
import { buildVoiceTrack, FakeVoice } from "../../media/src/index";
import { loadTokens } from "../../render/src/tokens";
import { createRuntime } from "../src/runtime";
import { runResearch } from "../src/local";
import { checkEvidence, DEMO_PAGES } from "../src/review/checks";
import { sceneTextMetrics } from "../src/production/text-metrics";
import { content } from "./content";

const db = await createTestDb();
const clock = new ManualClock("2026-12-21T01:00:00Z");
const rt = await createRuntime({}, { db, clock });
const slate = await runResearch(rt, { brandSlug: "demo" });
const store = new DiskStore(mkdtempSync(join(tmpdir(), "author-")));
const pass = { score: 5, reason: "" };
for (const idea of slate.ideas.filter((i) => i.status !== "rejected")) {
  const video = (await getVideo(db, idea.videoId))!;
  const brand = (await getBrand(db, video.brandId))!;
  const style = (await listBrandStyles(db, brand.id)).find((s) => s.id === video.styleId)!;
  const cand = (await listCandidates(db, brand.id)).find((c) => c.candidateId === video.candidateId)!;
  const lead = { url: cand.item.url, title: cand.item.title };
  const entry = content[video.topic]!;
  const input = {
    brand,
    style,
    topic: video.topic,
    angle: video.angle ?? video.topic,
    brief: FormatBrief.parse((await getLatestArtifact(db, video.id, "brief"))!.content),
    lessons: [] as string[],
    lead,
  };
  const key = writerFixtureKey(input);
  writeFileSync(join(DEFAULT_FIXTURES_DIR, "writer", key + ".json"), JSON.stringify(entry.script, null, 2) + "\n");
  const runner = createOfflineRunner({ db, clock });
  let script: Script;
  try {
    script = await writeScript(runner, input);
  } catch (e) {
    console.log("WRITER FAIL", video.topic, (e as Error).message);
    continue;
  }
  const planKey = createHash("sha256").update(JSON.stringify([brand.slug, script, []])).digest("hex").slice(0, 20);
  writeFileSync(join(DEFAULT_FIXTURES_DIR, "scene_planner", planKey + ".json"), JSON.stringify(entry.plan, null, 2) + "\n");
  let plan;
  try {
    plan = await planScenes(runner, { brand, style, script, problems: [] });
  } catch (e) {
    console.log("PLAN FAIL", video.topic, (e as Error).message);
    continue;
  }
  const { rows } = await db.query<{ role: string; model: string; status: string; error: string }>(
    "SELECT role, model, status, error FROM agent_runs WHERE role IN ('writer','scene_planner') ORDER BY started_at DESC LIMIT 2",
  );
  const voice = await buildVoiceTrack({ script, provider: new FakeVoice(), voiceId: "demo-en", store });
  const problems: string[] = [];
  for (const aspect of style.spec.aspects) {
    const ri = RenderInput.parse({
      aspect,
      tokens: loadTokens("demo"),
      language: "en",
      captionStyle: style.spec.captionStyle,
      fps: RENDER_FPS,
      durationMs: voice.durationMs,
      lines: voice.lines,
      scenes: timeScenes(plan, voice),
    });
    for (const m of sceneTextMetrics(ri))
      for (const i of checkSceneText(m)) problems.push(aspect + " " + m.sceneId + " " + i.detail);
    if (aspect === style.spec.aspects[0])
      for (const s of ri.scenes) problems.push(`  ${s.id} ${s.component} ${((s.endMs - s.startMs) / 1000).toFixed(1)}s`);
  }
  const answer = ReviewAnswer.parse({
    scores: { facts: pass, originality: pass, policy: pass, brand_fit: pass, quality: pass, sameness: pass },
    confident: true,
    originalityIn: "script",
    thumbnail: 1,
    summary: "x",
  });
  const checked = checkEvidence(answer, {
    script,
    captions: voice.lines.map((l) => l.captions.map((c) => c.text).join(" ")),
    pages: new Map(script.sources.map((s) => [s.url, DEMO_PAGES[s.url]!])),
    quality: [],
    order: plan.scenes.map((s) => s.component),
    history: [],
  });
  const lowered = Object.entries(checked.scores).filter(([, v]) => v.score < 4);
  console.log(
    `\n== ${video.topic}\n  writer ${key}\n  plan ${planKey}\n  runs ${JSON.stringify(rows)}\n  est ${estimateDurationSec(script).toFixed(1)}s voice ${(voice.durationMs / 1000).toFixed(1)}s\n  evidence ${JSON.stringify(lowered)}\n` +
      problems.join("\n"),
  );
}
await db.close();
