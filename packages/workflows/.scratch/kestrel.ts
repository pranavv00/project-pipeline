import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { applyVideoEvent, createVideo, DEMO_BRAND_ID } from "@studio/db";
import { DiskStore } from "@studio/storage";
import { reviewerFixtureKey, offlinePackage } from "@studio/agents";
import draft from "../../agents/fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";
import { winningTitle, PackageDraft } from "@studio/core";
import { createRuntime } from "../src/runtime";
import { demoRender } from "../src/review/demo";
import { production } from "../src/review/inputs";
const db = await createTestDb();
const clock = new ManualClock("2026-12-21T01:00:00Z");
const rt = await createRuntime({}, { db, clock, store: new DiskStore(mkdtempSync(join(tmpdir(), "k-"))) });
for (const v of [90, 50] as const) {
  const { videoId } = await createVideo(db, { brandId: DEMO_BRAND_ID, topic: "Kestrel pricing" + v }, { actor: "d", at: clock.now() });
  await applyVideoEvent(db, videoId, { type: "topic_approved" }, { actor: "d", at: clock.now() });
  await demoRender(rt, videoId, v);
  const data = (await production(db, videoId))!;
  const d = PackageDraft.parse(draft);
  console.log(v, data.captions, reviewerFixtureKey({ video: { frames: ["x"], captions: data.captions, onScreen: data.onScreen }, package: { title: winningTitle(d), thumbnails: d.thumbnails.map((text) => ({ text, path: "p" })) } as never }));
}
void offlinePackage;
await db.close();
