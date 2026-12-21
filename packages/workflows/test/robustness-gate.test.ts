// https://vitest.dev/api/test
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, afterAll, beforeEach, it, expect } from "vitest";
import { createOfflineRunner } from "@studio/agents";
import { ManualClock, type VideoId } from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  getLatestArtifact,
  getVideo,
  listPublications,
  listReviews,
  saveArtifact,
  saveReview,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import recording from "@studio/agents/fixtures/reviewer.json";
import { arrival, fixture } from "@studio/publisher/simulation";
import { demoOptions, demoRender } from "../src/review/demo";
import { createRuntime, decideVideo, runPublishing, runReview, type Runtime } from "../src/index";

let rt: Runtime, dir: string, size: number;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "gate-"));
  size = await fixture(dir);
  rt = await createRuntime({}, { db: await createTestDb(), clock, store: new DiskStore(dir) });
});
beforeEach(async () => {
  clock.set("2026-12-01T00:00:00Z");
  await rt.db.exec(
    "TRUNCATE videos,accounts,quota_ledger CASCADE; UPDATE brands SET autonomy_mode='automatic'",
  );
  rt = await createRuntime({}, { db: rt.db, clock, store: rt.store });
});
afterAll(async () => {
  await rt.db.close();
  await rm(dir, { recursive: true, force: true });
});

async function blocked(id: VideoId, reserved = false) {
  const result = await runPublishing(rt, id, wake);
  expect(result.state).not.toBe("scheduled");
  expect(result.state).not.toBe("published");
  if (!reserved) {
    expect(await listPublications(rt.db, id)).toEqual([]);
    expect(
      (
        await rt.db.query(
          "SELECT id FROM video_events WHERE video_id=$1 AND to_state='scheduled'",
          [id],
        )
      ).rows,
    ).toEqual([]);
  } else {
    expect(result.state).toBe("needs_human");
    expect(result.destinations.map((d) => d.reason)).toEqual(["review", "review"]);
  }
  for (const channel of [rt.publisher.fake!.youtube, rt.publisher.fake!.instagram]) {
    expect(channel.calls).toEqual([]);
    expect(channel.posts).toEqual([]);
  }
}

async function rendered(sensitive = false) {
  const opts = { actor: "test", at: clock.now() };
  const { videoId } = await createVideo(
    rt.db,
    { brandId: DEMO_BRAND_ID, topic: "Kestrel", sensitive },
    opts,
  );
  await applyVideoEvent(rt.db, videoId, { type: "topic_approved" }, opts);
  await demoRender(rt, videoId, 50);
  return videoId;
}
const options = {
  ...demoOptions,
  inspect: () => Promise.resolve({ frames: ["sample.png"], quality: [] }),
};
const unsure = { output: { ...recording, confident: false } };
it.each(["approve_all", "approve_flagged", "automatic"])(
  "holds a sensitive passing review in %s",
  async (mode) => {
    await rt.db.query("UPDATE brands SET autonomy_mode=$1", [mode]);
    const id = await rendered(true);
    await runReview(rt, id, options);
    expect(await listReviews(rt.db, id)).toMatchObject([{ verdict: "pass" }]);
    expect(await getVideo(rt.db, id)).toMatchObject({
      state: "needs_human",
      holdReason: "sensitive_topic",
    });
    await blocked(id);
  },
);

it.each([
  "absent",
  "missing source",
  "unavailable",
  "invalid",
  "unsure",
  "second opinion",
  "send back",
])("blocks review failure through both platforms: %s", async (reason) => {
  if (reason === "absent") return blocked(await createVideoAt(rt.db, "packaged"));
  if (reason === "second opinion")
    await rt.db.exec("UPDATE brands SET autonomy_mode='approve_all'");
  const id = await rendered();
  if (reason === "second opinion") {
    expect(await runReview(rt, id, options)).toMatchObject({ hold: "awaiting_approval" });
    await decideVideo(rt.db, id, { type: "release", to: "packaged" }, clock.now());
  }
  const invalid = { output: {} };
  const reviewer =
    reason === "invalid"
      ? [invalid, invalid, invalid]
      : reason === "unsure"
        ? [unsure]
        : reason === "send back"
          ? [
              {
                output: {
                  ...recording,
                  scores: { ...recording.scores, facts: { score: 2, reason: "Unsupported" } },
                },
              },
            ]
          : [{ unavailable: "offline" }];
  rt.agents = createOfflineRunner({ db: rt.db, clock, script: { reviewer } });
  const outcome = await runReview(
    rt,
    id,
    reason === "missing source"
      ? { ...options, readSource: () => Promise.resolve(undefined) }
      : options,
  );
  if (reason === "send back") expect(outcome.to).toBe("writer");
  else {
    expect(outcome).toMatchObject({
      state: "needs_human",
      hold: ["unavailable", "second opinion"].includes(reason)
        ? "reviewer_unavailable"
        : "reviewer_unsure",
    });
    await expect(decideVideo(rt.db, id, { type: "approve" }, clock.now())).rejects.toThrow(
      outcome.hold === "reviewer_unsure" ? /reviewer was unsure/ : /unavailable/,
    );
  }
  await blocked(id);
});

async function invalidate(id: VideoId, reason: string) {
  const { db } = rt;
  if (reason === "deleted") {
    // Simulate damaged storage independently of the append-only trigger.
    await db.exec("ALTER TABLE reviews DISABLE TRIGGER reviews_append_only");
    try {
      await db.query("DELETE FROM reviews WHERE video_id=$1", [id]);
    } finally {
      await db.exec("ALTER TABLE reviews ENABLE TRIGGER reviews_append_only");
    }
    return;
  }
  if (reason === "superseded") {
    const [review] = await listReviews(db, id);
    return saveReview(db, {
      ...review!,
      sendBackTo: undefined,
      attempt: 2,
      verdict: "needs_human",
      reviewer: "second opinion",
    });
  }
  const kind = reason === "package" ? "package" : "render";
  const previous = (await getLatestArtifact(db, id, kind, kind === "package" ? "" : "9:16"))!;
  return saveArtifact(db, {
    videoId: id,
    kind,
    variant: previous.variant,
    content: previous.content,
    createdBy: "test",
  });
}

for (const reserved of [false, true]) {
  it.each(["deleted", "superseded", "package", "render"])(
    `blocks %s evidence ${reserved ? "after" : "before"} reservation`,
    async (reason) => {
      const id = await arrival(rt.db, clock, size);
      if (reserved) await rt.publisher.schedule(id);
      await invalidate(id, reason);
      await blocked(id, reserved);
    },
  );
}

// The state writer compares only the package ID at slot assignment.
it.each(["deleted", "superseded", "render"])(
  "rejects direct slot assignment after %s evidence",
  async (reason) => {
    const id = await arrival(rt.db, clock, size);
    await invalidate(id, reason);
    await expect(
      applyVideoEvent(
        rt.db,
        id,
        { type: "slot_assigned" },
        { actor: "scheduler", at: clock.now() },
      ),
    ).rejects.toThrow(/review|render/);
  },
);

it("requires a fresh review after an unsure verdict", async () => {
  const id = await rendered();
  rt.agents = createOfflineRunner({ db: rt.db, clock, script: { reviewer: [unsure] } });
  await runReview(rt, id, options);
  await expect(decideVideo(rt.db, id, { type: "approve" }, clock.now())).rejects.toThrow(
    /reviewer was unsure/,
  );
  await blocked(id);
  await decideVideo(rt.db, id, { type: "release", to: "packaged" }, clock.now());
  rt.agents = createOfflineRunner({
    db: rt.db,
    clock,
    script: { reviewer: [{ output: recording }] },
  });
  expect(await runReview(rt, id, options)).toMatchObject({ state: "reviewed", attempt: 2 });
});

// Updating a package in place preserves the ID used as review evidence.
it.each([false, true])("blocks an in-place title change with reserved=%s", async (reserved) => {
  const id = await arrival(rt.db, clock, size);
  if (reserved) await rt.publisher.schedule(id);
  await rt.db.query(
    "UPDATE artifacts SET content=jsonb_set(content,'{title}',to_jsonb('Unreviewed'::text)) WHERE video_id=$1 AND kind='package'",
    [id],
  );
  await blocked(id, reserved);
});

// One live post makes the video published. The other destination waits, visibly, for a reconnect
// (publishing.verify3.test.ts covers the delivery that follows).
it("holds only the destination that lost authorization, and alerts the operator", async () => {
  const id = await arrival(rt.db, clock, size);
  rt.publisher.fake!.youtube.script.push("auth");
  await runPublishing(rt, id, wake);
  expect((await getVideo(rt.db, id))?.state).toBe("published");
  const posts = await listPublications(rt.db, id);
  expect(posts.find((p) => p.platform === "youtube")).toMatchObject({
    status: "held",
    status_reason: "auth",
  });
  expect(posts.find((p) => p.platform === "instagram")?.status).toBe("confirmed");
  const alerts = await rt.db.query("SELECT 1 FROM alerts WHERE account_id=$1", [
    posts.find((p) => p.platform === "youtube")!.account_id,
  ]);
  expect(alerts.rows).toHaveLength(1);
});

// The scheduled release path skips the state writer's slot_assigned check.
it.each(["deleted", "superseded", "package", "render"])(
  "rejects a direct release to scheduled after %s evidence",
  async (reason) => {
    const id = await arrival(rt.db, clock, size);
    await rt.publisher.schedule(id);
    const opts = { actor: "operator", at: clock.now() };
    await applyVideoEvent(rt.db, id, { type: "escalated", reason: "stage_failed" }, opts);
    await invalidate(id, reason);
    await expect(
      applyVideoEvent(rt.db, id, { type: "human_released", to: "scheduled" }, opts),
    ).rejects.toThrow(/review|render|package/);
  },
);

// Ownership is enforced per video ID. A second video ID can reference the very same MP4.
it("prevents identical media reaching a second brand under another video ID", async () => {
  const first = await arrival(rt.db, clock, size);
  const second = await arrival(rt.db, clock, size, 2);
  await rt.db.exec(`INSERT INTO brands(slug,name,language,profile)
 SELECT 'second','Second',language,profile FROM brands WHERE slug='demo'`);
  await rt.db.query(
    "UPDATE videos SET brand_id=(SELECT id FROM brands WHERE slug='second'),style_id=NULL WHERE id=$1",
    [second],
  );
  await runPublishing(rt, first, wake);
  await runPublishing(rt, second, wake);
  const accounts = new Set(rt.publisher.fake!.youtube.posts.map((post) => post.account));
  expect(accounts.size).toBeLessThanOrEqual(1);
});

it("does not persist token-shaped reviewer prose outside the vault", async () => {
  const id = await rendered();
  const token = "ya29.syntheticReviewerSecret123456789";
  rt.agents = createOfflineRunner({
    db: rt.db,
    clock,
    script: { reviewer: [{ output: { ...recording, summary: "Check " + token } }] },
  });
  await runReview(rt, id, options);
  const hits = await rt.db.query(
    `SELECT 'reviews' AS source FROM reviews WHERE summary LIKE $1
 UNION SELECT 'review_assessments' FROM review_assessments WHERE assessment::text LIKE $1
 UNION SELECT 'video_events' FROM video_events e WHERE row_to_json(e)::text LIKE $1
 UNION SELECT 'videos' FROM videos WHERE state_detail LIKE $1
 UNION SELECT 'agent_runs' FROM agent_runs WHERE output::text LIKE $1`,
    ["%" + token + "%"],
  );
  expect(hits.rows).toEqual([]);
});
