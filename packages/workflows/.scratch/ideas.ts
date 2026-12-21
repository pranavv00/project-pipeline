import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { getVideo, listCandidates, getBrand, listBrandStyles } from "@studio/db";
import { writerFixtureKey } from "@studio/agents";
import { createRuntime } from "../src/runtime";
import { runResearch } from "../src/local";
const db = await createTestDb();
const clock = new ManualClock("2026-12-21T01:00:00Z");
const rt = await createRuntime({}, { db, clock });
const slate = await runResearch(rt, { brandSlug: "demo" });
const out = [];
for (const idea of slate.ideas.filter((i) => i.status !== "rejected")) {
  const video = (await getVideo(db, idea.videoId))!;
  const brand = (await getBrand(db, video.brandId))!;
  const style = (await listBrandStyles(db, brand.id)).find((s) => s.id === video.styleId)!;
  const cand = (await listCandidates(db, brand.id)).find((c) => c.candidateId === video.candidateId)!;
  const lead = { url: cand.item.url, title: cand.item.title };
  out.push({ topic: video.topic, angle: video.angle, style: style.slug, lead,
    key: writerFixtureKey({ brand, style, topic: video.topic, angle: video.angle ?? video.topic, lead, lessons: [] }) });
}
console.log(JSON.stringify(out, null, 2));
await db.close();
