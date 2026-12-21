// https://vitest.dev/api/test
import { beforeAll, afterAll, it, expect } from "vitest";
import { createOfflineRunner, DEFAULT_BUDGET } from "@studio/agents";
import { ManualClock, VoiceTrack, Script } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getVideo,
  getLatestArtifact,
  recordAgentRun,
  saveArtifact,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { temporary } from "@studio/media/ffmpeg";
import {
  createProductionActivities,
  createResearchActivities,
  createRuntime,
  runProduction,
  type Runtime,
} from "../src/index";

let rt: Runtime;
const clock = new ManualClock("2026-12-21T08:00:00Z");
beforeAll(async () => {
  rt = await createRuntime({}, { clock, db: await createTestDb() });
});
afterAll(() => rt.db.close());

it.each(["approve_all", "approve_flagged", "automatic"])(
  "holds all six sensitive categories in %s",
  async (mode) => {
    const { db } = rt;
    await db.query("UPDATE brands SET autonomy_mode=$1", [mode]);
    const topics = [
      "Founder died",
      "Communal riots",
      "चुनाव",
      "Home remedies",
      "Stock tips",
      "Founder accused of bribery",
    ];
    for (const topic of topics) {
      const { videoId } = await runProduction(rt, { brandSlug: "demo", topic });
      expect(await getVideo(db, videoId), topic).toMatchObject({
        state: "needs_human",
        holdReason: "sensitive_topic",
        sensitive: true,
      });
      expect(await getLatestArtifact(db, videoId, "script")).toBeUndefined();
    }
  },
);

it.each(["tokens", "milliseconds"])(
  "stops production when stored %s exhaust this video's budget",
  async (limit) => {
    const { db } = rt;
    const videoId = await createVideoAt(db, "approved");
    await recordAgentRun(db, {
      videoId,
      role: "analyst",
      mode: "fixture",
      status: "ok",
      attempt: 1,
      startedAt: clock.now(),
      inputTokens: limit === "tokens" ? DEFAULT_BUDGET.maxTokensPerVideo : 0,
      durationMs: limit === "milliseconds" ? DEFAULT_BUDGET.maxMillisPerVideo : 0,
      outputTokens: 0,
      costUsd: 0,
    });
    await runProduction(rt, { brandSlug: "demo", videoId });
    expect(await getVideo(db, videoId)).toMatchObject({
      state: "needs_human",
      holdReason: "budget_exceeded",
    });
    expect(
      (
        await db.query("SELECT status FROM agent_runs WHERE video_id=$1 AND role='writer'", [
          videoId,
        ])
      ).rows,
    ).toEqual([{ status: "over_budget" }]);
    expect(await getLatestArtifact(db, videoId, "script")).toBeUndefined();
  },
);

it("uses the current brand dictionary and speaks lakh and crore before synthesis", async () => {
  await temporary(async (dir) => {
    const { db } = rt;
    const acts = createProductionActivities({ ...rt, store: new DiskStore(dir) });
    for (const pronunciation of ["engine x", "en jinx"]) {
      await db.query(
        "UPDATE brands SET profile=jsonb_set(profile,'{pronunciation,nginx}',to_jsonb($1::text)) WHERE id=$2",
        [pronunciation, DEMO_BRAND_ID],
      );
      const videoId = await createVideoAt(db, "planned");
      const script = Script.parse({
        workingTitle: "Prices",
        language: "en",
        styleSlug: "daily",
        sources: [{ url: "https://example.org", title: "News", publisher: "Demo" }],
        lines: ["nginx", "1,00,000", "1,00,00,000"].map((text, i) => ({
          id: "L" + (i + 1),
          beat: "story",
          text,
        })),
      });
      await saveArtifact(db, {
        videoId,
        kind: "script",
        content: script,
        createdBy: "test",
        idempotencyKey: "production:script",
      });
      await acts.voice({ videoId });
      const voice = VoiceTrack.parse((await getLatestArtifact(db, videoId, "voice"))?.content);
      expect(voice.lines.map((line) => line.spokenText)).toEqual([
        pronunciation,
        "one lakh",
        "one crore",
      ]);
      // The voice hears the respelling. Word timings keep the written name.
      expect(voice.lines[0]!.words.map((w) => w.text)).toEqual(["nginx"]);
      expect(voice.lines[0]!.captions[0]!.text).toBe("nginx");
    }
  });
});

// The worker can die after the editor answers and before its result is delivered.
it("replays the same editor activity without billing a second attempt", async () => {
  const { db } = rt;
  const acts = createResearchActivities({ ...rt, agents: createOfflineRunner({ db, clock }) });
  const input = { brandId: DEMO_BRAND_ID, day: "2026-12-21" };
  const { shortlist } = await acts.scout(input);
  const videoIds = shortlist.map((i) => i.videoId);
  for (const videoId of videoIds) await acts.writeBrief({ ...input, videoId });
  const request = { ...input, videoIds };
  const first = await acts.decideTopics(request);
  const again = await acts.decideTopics(request);
  if (!first.ok || !again.ok) throw new Error("The editor stopped");
  expect(first.decisions).toHaveLength(videoIds.length);
  expect(new Set(again.decisions)).toEqual(new Set(first.decisions));
  expect(
    (await db.query("SELECT id FROM agent_runs WHERE role='editor_in_chief' AND status='ok'")).rows,
  ).toHaveLength(1);
});

it.each(["approve_all", "approve_flagged", "automatic"])(
  "holds a sensitive research admission in %s despite an unflagged decision",
  async (mode) => {
    const db = await createTestDb();
    try {
      await db.query("UPDATE brands SET autonomy_mode=$1", [mode]);
      const runtime = await createRuntime({}, { db, clock });
      const acts = createResearchActivities(runtime);
      const brandId = DEMO_BRAND_ID;
      const { shortlist } = await acts.scout({ brandId, day: "2026-12-21" });
      const { candidateId, videoId } = shortlist[0]!;
      const result = await acts.admitIdea({
        brandId,
        decision: {
          candidateId,
          verdict: "approve",
          topic: "New home remedies",
          angle: "A look at the evidence",
          reason: "Public interest",
          sensitive: false,
          breaking: false,
          freshnessHours: 24,
        },
      });
      expect(result.status).toBe("held_sensitive");
      expect(await getVideo(db, videoId)).toMatchObject({
        state: "needs_human",
        holdReason: "sensitive_topic",
      });
    } finally {
      await db.close();
    }
  },
);
