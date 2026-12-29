import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ManualClock, SourceClip } from "@studio/core";
import {
  applyVideoEvent,
  DEMO_BRAND_ID,
  getBrandBySlug,
  getLatestArtifact,
  getVideo,
  getVideoOrigin,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { temporary } from "@studio/media/ffmpeg";
import { DiskStore } from "@studio/storage";
import { pipelineActivities } from "../pipeline/activities";
import { setup } from "../pipeline/fixture";
import { createRuntime, type Runtime } from "../runtime";
import { DEMO_WORDS, makeClip, patternRenderer, placedTranscriber } from "./fixture";
import { startFootage } from "./local";

let rt: Runtime;
let dir: string;
const clock = new ManualClock("2026-12-21T00:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "footage-local-"));
  rt = await createRuntime({}, { db: await createTestDb(), clock, store: new DiskStore(dir) });
});

afterAll(async () => {
  await rt.db.close();
  await rm(dir, { recursive: true, force: true });
});

describe("footage intake and routing", () => {
  it("intake opens one approved footage video per file", async () => {
    const clipPath = join(dir, "intake.mp4");
    await makeClip(clipPath);
    const first = await startFootage(rt, { brandSlug: "demo", file: clipPath, own: true });
    const second = await startFootage(rt, { brandSlug: "demo", file: clipPath, own: true });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.videoId).toBe(first.videoId);
    expect(await getVideoOrigin(rt.db, first.videoId)).toBe("footage");

    const { rows: artifacts } = await rt.db.query<{ kind: string }>(
      "SELECT kind FROM artifacts WHERE video_id=$1 AND kind='source_clip'",
      [first.videoId],
    );
    expect(artifacts).toHaveLength(1);
    const clipRow = await getLatestArtifact(rt.db, first.videoId, "source_clip");
    const clip = SourceClip.parse(clipRow!.content);
    expect(clip.declaration.fileName).toBe(basename(clipPath));
    expect(clip.original.storageKey).toBe(
      `footage/${DEMO_BRAND_ID}/${clip.original.sha256}/original.mp4`,
    );
    expect(clip.normalised.storageKey).toBe(
      `footage/${DEMO_BRAND_ID}/${clip.original.sha256}/normalised-${clip.normalised.sha256}.mp4`,
    );
    await temporary(async (tmp) => {
      await rt.store.getToFile(clip.original.storageKey, join(tmp, "orig.mp4"));
      await rt.store.getToFile(clip.normalised.storageKey, join(tmp, "norm.mp4"));
    });

    const { rows: events } = await rt.db.query<{ type: string }>(
      "SELECT event->>'type' AS type FROM video_events WHERE video_id=$1 ORDER BY id",
      [first.videoId],
    );
    expect(events.map((e) => e.type)).toEqual(["created", "topic_approved"]);
  }, 180_000);

  it("intake refuses a clip that another brand has, even when both bring it at once", async () => {
    const demo = (await getBrandBySlug(rt.db, "demo"))!;
    await rt.db.query(
      `INSERT INTO brands(slug,name,language,profile)
       SELECT 'second','Second Channel',language,profile FROM brands WHERE id=$1`,
      [DEMO_BRAND_ID],
    );
    const bring = (brandSlug: string, file: string) =>
      startFootage(rt, { brandSlug, file, own: true });
    const count = async () =>
      Number((await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos")).rows[0]!.c);

    const clipPath = join(dir, "two-brands.mp4");
    await makeClip(clipPath, 14);
    expect((await bring("demo", clipPath)).ok).toBe(true);
    const before = await count();
    expect(await bring("second", clipPath)).toMatchObject({
      ok: false,
      refusal: { reason: "other_brand", detail: expect.stringContaining(demo.name) as string },
    });
    expect(await count()).toBe(before);

    const racePath = join(dir, "race.mp4");
    await makeClip(racePath, 15);
    const both = await Promise.all([bring("demo", racePath), bring("second", racePath)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await count()).toBe(before + 1);

    // Brought to the wrong brand and dropped before it was ever posted, the clip is free again.
    const wrongPath = join(dir, "wrong-brand.mp4");
    await makeClip(wrongPath, 16);
    const wrong = await bring("demo", wrongPath);
    if (!wrong.ok) throw new Error(wrong.refusal.detail);
    await applyVideoEvent(
      rt.db,
      wrong.videoId,
      { type: "failed" },
      { actor: "operator", detail: "wrong brand", idempotencyKey: "dropped:" + wrong.videoId },
    );
    expect((await bring("second", wrongPath)).ok).toBe(true);
  }, 240_000);

  it("intake refuses a URL, a folder and a missing declaration before making a video", async () => {
    const before = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    const url = await startFootage(rt, {
      brandSlug: "demo",
      file: "https://example.com/a.mp4",
      own: true,
    });
    expect(url.ok).toBe(false);
    if (!url.ok) expect(url.refusal.reason).toBe("not_a_local_file");

    const folder = await startFootage(rt, { brandSlug: "demo", file: dir, own: true });
    expect(folder.ok).toBe(false);
    if (!folder.ok) expect(folder.refusal.reason).toBe("not_a_local_file");

    const missingOwn = await startFootage(rt, {
      brandSlug: "demo",
      file: join(dir, "intake.mp4"),
      own: false,
    });
    expect(missingOwn.ok).toBe(false);

    const after = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    expect(after.rows[0]).toEqual(before.rows[0]);
  }, 180_000);

  it("produceStage sends a footage video to the footage orchestration", async () => {
    const clipPath = join(dir, "route-footage.mp4");
    // A different length gives this clip its own SHA-256 instead of reusing test 1's video.
    await makeClip(clipPath, 13);
    const started = await startFootage(rt, {
      brandSlug: "demo",
      file: clipPath,
      own: true,
      look: "editorial",
    });
    if (!started.ok) throw new Error(started.refusal.detail);
    const acts = pipelineActivities(rt, {
      footage: {
        transcriber: placedTranscriber(DEMO_WORDS, join(dir, "route-footage-tr.json")),
        reelRenderer: patternRenderer,
        cacheDir: join(dir, "chunks-route-footage"),
      },
    });
    await acts.produceStage(started.videoId);
    const video = await getVideo(rt.db, started.videoId);
    expect(video?.state, `${video?.holdReason}: ${video?.stateDetail}`).toBe("rendered");
    expect(await getLatestArtifact(rt.db, started.videoId, "script")).toBeUndefined();
  }, 180_000);

  it("a generated video still goes to production", async () => {
    await temporary(async (tmp) => {
      const s = await setup(tmp);
      try {
        await pipelineActivities(s.rt, s.options).produceStage(s.id);
        const script = await getLatestArtifact(s.rt.db, s.id, "script");
        const video = await getVideo(s.rt.db, s.id);
        expect(Boolean(script) || video?.state === "needs_human").toBe(true);
        expect(await getLatestArtifact(s.rt.db, s.id, "cut_list")).toBeUndefined();
      } finally {
        await s.rt.db.close();
      }
    });
  }, 180_000);
});
