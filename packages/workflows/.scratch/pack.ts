import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOfflineRunner, DEFAULT_FIXTURES_DIR, draftPackage, fixtureKeyFor } from "@studio/agents";
import { Script, VideoId, longestSharedRun } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { createVideo, DEMO_BRAND_ID } from "@studio/db";
import { DEMO_PAGES } from "../src/review/checks";
import { content, packages } from "./content";
const db = await createTestDb();
const { videoId } = await createVideo(db, { brandId: DEMO_BRAND_ID, topic: "x" }, { actor: "t", at: new Date() });
for (const { script: raw } of Object.values(content)) {
  const script = Script.parse(raw);
  const key = fixtureKeyFor(script.language + " " + script.workingTitle);
  writeFileSync(join(DEFAULT_FIXTURES_DIR, "packager", key + ".json"), JSON.stringify(packages[script.workingTitle], null, 2) + "\n");
  const r = await draftPackage(createOfflineRunner({ db }), videoId, script);
  const copy = [...r.draft.titles.map((t) => t.title), r.draft.summary, ...r.draft.thumbnails].join(" ");
  const run = Math.max(...script.sources.map((s) => longestSharedRun(copy, DEMO_PAGES[s.url]!)));
  const e = await db.query("SELECT error FROM agent_runs WHERE status<>'ok'"); if (e.rows.length) console.log(e.rows);
  console.log(key, "fallback", r.fallback, "longest run", run);
}
await db.close();
