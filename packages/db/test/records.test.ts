import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEMO_BRAND_ID,
  NEWS_STYLE_ID,
  acknowledgeAlert,
  getLatestArtifact,
  getVideo,
  getVideoProgress,
  listArtifacts,
  listOpenAlerts,
  listVideos,
  markVideoFlagged,
  raiseAlert,
  saveArtifact,
  setVideoProgress,
  updateVideoEditorial,
  type Db,
} from "../src/index";
import { createTestDb, createVideoAt } from "../src/testing";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

describe("artifacts", () => {
  it("adds a version each time and keeps the old ones", async () => {
    const videoId = await createVideoAt(db, "approved");
    const first = await saveArtifact(db, {
      videoId,
      kind: "script",
      content: { text: "first draft" },
      createdBy: "writer",
    });
    const second = await saveArtifact(db, {
      videoId,
      kind: "script",
      content: { text: "second draft" },
      createdBy: "writer",
    });
    expect(first.artifact.version).toBe(1);
    expect(second.artifact.version).toBe(2);
    expect((await getLatestArtifact(db, videoId, "script"))?.content).toEqual({
      text: "second draft",
    });
    expect((await listArtifacts(db, videoId)).map((a) => a.version)).toEqual([1, 2]);
  });

  it("versions each variant on its own", async () => {
    const videoId = await createVideoAt(db, "planned");
    const save = (variant: string) =>
      saveArtifact(db, {
        videoId,
        kind: "render",
        variant,
        storageKey: `renders/${videoId}/${variant}.mp4`,
        createdBy: "producer",
      });
    expect((await save("9x16")).artifact.version).toBe(1);
    expect((await save("16x9")).artifact.version).toBe(1);
    expect((await save("9x16")).artifact.version).toBe(2);
    expect((await getLatestArtifact(db, videoId, "render", "16x9"))?.version).toBe(1);
    expect(await getLatestArtifact(db, videoId, "render")).toBeUndefined();
  });

  it("stores the same idempotency key once", async () => {
    const videoId = await createVideoAt(db, "candidate");
    const brief = {
      videoId,
      kind: "brief" as const,
      content: { hook: "a question" },
      createdBy: "analyst",
    };
    const first = await saveArtifact(db, { ...brief, idempotencyKey: "brief:1" });
    const again = await saveArtifact(db, { ...brief, idempotencyKey: "brief:1" });
    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(again.artifact.id).toBe(first.artifact.id);
    expect(await listArtifacts(db, videoId)).toHaveLength(1);
  });

  it("gives racing saves different versions", async () => {
    const videoId = await createVideoAt(db, "approved");
    const saves = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        saveArtifact(db, { videoId, kind: "script", content: { n }, createdBy: "writer" }),
      ),
    );
    expect(saves.map((s) => s.artifact.version).sort()).toEqual([1, 2, 3, 4]);
  });
});

describe("videos", () => {
  it("updates editorial fields and leaves the rest, state included", async () => {
    const videoId = await createVideoAt(db, "candidate", { topic: "Source headline" });
    const deadline = new Date("2026-12-23T06:30:00Z");
    await updateVideoEditorial(db, videoId, {
      topic: "Why the new chip rules matter",
      angle: "What changes for Indian startups",
      styleId: NEWS_STYLE_ID,
      freshnessDeadline: deadline,
      sensitive: true,
    });
    await updateVideoEditorial(db, videoId, { priority: 1 });
    await markVideoFlagged(db, videoId);

    expect(await getVideo(db, videoId)).toMatchObject({
      topic: "Why the new chip rules matter",
      angle: "What changes for Indian startups",
      styleId: NEWS_STYLE_ID,
      freshnessDeadline: deadline,
      sensitive: true,
      priority: 1,
      flagged: true,
      state: "candidate",
      heldFrom: null,
    });
  });

  it("lists by brand and state, urgent first", async () => {
    const normal = await createVideoAt(db, "rendered");
    const urgent = await createVideoAt(db, "rendered");
    await updateVideoEditorial(db, urgent, { priority: 1 });
    const listed = await listVideos(db, { brandId: DEMO_BRAND_ID, states: ["rendered"] });
    expect(listed.map((v) => v.id)).toEqual([urgent, normal]);
    expect(listed.every((v) => v.state === "rendered")).toBe(true);
  });

  it("keeps one progress line per video and restarts the clock on a new activity", async () => {
    const videoId = await createVideoAt(db, "approved");
    const t0 = new Date("2026-12-21T10:00:00Z");
    const t1 = new Date("2026-12-21T10:02:00Z");
    const t2 = new Date("2026-12-21T10:05:00Z");
    await setVideoProgress(db, {
      videoId,
      stage: "writer",
      activity: "Reading the sources",
      at: t0,
    });
    await setVideoProgress(db, {
      videoId,
      stage: "writer",
      activity: "Reading the sources",
      detail: "3 of 5",
      at: t1,
    });
    expect(await getVideoProgress(db, videoId)).toMatchObject({
      activity: "Reading the sources",
      detail: "3 of 5",
      startedAt: t0,
      updatedAt: t1,
    });
    await setVideoProgress(db, {
      videoId,
      stage: "writer",
      activity: "Writing the script",
      at: t2,
    });
    expect(await getVideoProgress(db, videoId)).toMatchObject({
      activity: "Writing the script",
      detail: null,
      startedAt: t2,
    });
  });
});

describe("alerts", () => {
  it("raises an open alert once, and again after it is acknowledged", async () => {
    const alert = {
      level: "warning" as const,
      kind: "research_stopped",
      message: "Research for Tech in 24 stopped: over budget",
      brandId: DEMO_BRAND_ID,
      dedupeKey: "research_stopped:demo:2026-12-21",
    };
    expect(await raiseAlert(db, alert)).toBe(true);
    expect(await raiseAlert(db, alert)).toBe(false);
    const open = await listOpenAlerts(db);
    expect(open.filter((a) => a.kind === "research_stopped")).toHaveLength(1);

    await acknowledgeAlert(db, open[0]!.id);
    expect((await listOpenAlerts(db)).filter((a) => a.kind === "research_stopped")).toHaveLength(0);
    expect(await raiseAlert(db, alert)).toBe(true);
  });

  it("does not dedupe alerts that have no key", async () => {
    const before = (await listOpenAlerts(db)).length;
    await raiseAlert(db, { level: "info", kind: "note", message: "one" });
    await raiseAlert(db, { level: "info", kind: "note", message: "two" });
    expect((await listOpenAlerts(db)).length).toBe(before + 2);
  });
});
