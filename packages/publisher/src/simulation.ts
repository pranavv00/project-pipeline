import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualClock, DAY, MINUTE, type Clock, type Platform, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  NEWS_STYLE_ID,
  createVideo,
  applyVideoEvent,
  saveArtifact,
  saveReview,
  listPublications,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb, PASSING_SCORES } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { prepareDelivery } from "./contracts";
import { createPublisher } from "./index";

/** Make a small real MP4 so even the offline exercise runs the delivery preflight. */
export async function fixture(dir: string) {
  const file = join(dir, "demo.mp4");
  await promisify(execFile)("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=size=270x480:rate=30",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000",
    "-t",
    "4",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    "-use_editlist",
    "0",
    file,
  ]);
  await new DiskStore(dir).put("cover.jpg", Buffer.from([255, 216, 255, 217]));
  return (await stat(file)).size;
}

/** Produce a version-bound pass using the ordinary video event and review writers. */
export async function arrival(
  db: Db,
  clock: Clock,
  size: number,
  day = 1,
  priority = 0,
  dimensions = { width: 270, height: 480 },
) {
  const options = { actor: "simulation", at: clock.now() };
  const { videoId } = await createVideo(
    db,
    { brandId: DEMO_BRAND_ID, styleId: NEWS_STYLE_ID, topic: "Daily tech " + day, priority },
    options,
  );
  for (const type of ["topic_approved", "script_written", "scenes_planned"] as const)
    await applyVideoEvent(db, videoId, { type }, options);
  const { artifact } = await saveArtifact(db, {
    videoId,
    kind: "render",
    variant: "9:16",
    storageKey: "demo.mp4",
    createdBy: "simulation",
    content: {
      aspect: "9:16",
      storageKey: "demo.mp4",
      ...dimensions,
      fps: 30,
      durationMs: 4000,
      videoCodec: "h264",
      audioCodec: "aac",
      sizeBytes: size,
      loudnessLufs: -14,
      scenes: [],
    },
  });
  await applyVideoEvent(db, videoId, { type: "render_completed" }, options);
  const ref = { aspect: "9:16", id: artifact.id } as const;
  const pkg = await saveArtifact(db, {
    videoId,
    kind: "package",
    createdBy: "simulation",
    content: prepareDelivery(videoId, {
      title: "Daily tech " + day,
      description: "Tech news",
      tags: ["tech"],
      caption: "Daily tech " + day,
      thumbnailKey: "cover.jpg",
      styleVersion: "news-v1",
      renders: { youtube: ref, instagram: ref },
    }),
  });
  await applyVideoEvent(db, videoId, { type: "package_built" }, options);
  await saveReview(db, {
    videoId,
    attempt: 1,
    scores: PASSING_SCORES,
    packageArtifactId: pkg.artifact.id,
    reviewer: "operator",
    verdict: "pass",
    summary: "Simulation pass",
    at: clock.now(),
  });
  await applyVideoEvent(db, videoId, { type: "review_recorded" }, options);
  await applyVideoEvent(db, videoId, { type: "review_passed" }, options);
  return videoId;
}

/** Fourteen daily arrivals in an isolated database, then drain any displaced last slot. */
export async function simulate(faults = false) {
  const db = await createTestDb();
  const dir = await mkdtemp(join(tmpdir(), "studio-sim-"));
  try {
    const size = await fixture(dir);
    const start = Date.parse("2026-12-01T00:00:00Z");
    const clock = new ManualClock(new Date(start));
    const studio = createPublisher({ db, clock, store: new DiskStore(dir), dryRun: true });
    const fake = studio.fake!;
    const arrivals: VideoId[] = [];
    const events: string[] = [];
    for (let day = 0; day <= (faults ? 14 : 13); day++) {
      clock.set(new Date(start + day * DAY));
      if (faults) {
        if (day === 1) fake.youtube.script.push("timeout_made");
        if (day === 2) fake.instagram.script.push("timeout_late");
        if (day === 3) fake.youtube.script.push("quota");
        if (day === 5) fake.instagram.script.push("auth");
        if (day === 8) {
          fake.instagram.finishDelayedUploads();
          // Simulate the operator releasing the delayed negative result.
          await db.query(
            "UPDATE publications SET status='scheduled',status_reason=NULL WHERE status='held' AND status_reason='absent'",
          );
          await db.query(`UPDATE accounts
             SET status = 'active', status_reason = NULL
             WHERE platform = 'instagram'`);
        }
        if (day === 10 || day === 11) await setPublishingPaused(db, day === 10, clock.now());
      }
      if (day < 14) {
        const id = await arrival(db, clock, size, day + 1);
        arrivals.push(id);
        await studio.schedule(id);
      }
      // UTC midnight, then each demo slot's gate, upload and confirmation times.
      for (const minute of [0, 750, 780, 795, 900, 925, 930, 945]) {
        clock.set(new Date(start + day * DAY + minute * MINUTE));
        for (let i = 0; i < (faults ? 2 : 1); i++) {
          const before = fake.instagram.calls.length;
          const results = await studio.tick();
          const created = fake.instagram.calls.slice(before).includes("create");
          if (minute === 900 && created)
            throw new Error("Instagram prepared before the five-minute window");
          if (!faults && minute === 925 && !created)
            throw new Error("Instagram missed its five-minute window");
          events.push(...results.filter((x) => ["held", "moved", "adopted"].includes(x)));
        }
      }
    }
    const rows = await listPublications(db);
    function report(platform: Platform) {
      const posts = fake[platform].posts.filter((post) => post.visible);
      const held: Record<string, number> = {};
      let missed = 0,
        double = 0,
        confirmed = 0;
      for (const id of arrivals) {
        const key = id + ":" + platform;
        const n = posts.filter((p) => p.key === key).length;
        const row = rows.find((p) => p.idempotency_key === key);
        double += Math.max(0, n - 1);
        if (row?.status === "held" && row.status_reason)
          held[row.status_reason] = (held[row.status_reason] ?? 0) + 1;
        if (n === 0 || row?.status !== "confirmed") missed++;
        if (row?.status === "confirmed") confirmed++;
      }
      return { expected: arrivals.length, made: posts.length, confirmed, missed, double, held };
    }
    return { youtube: report("youtube"), instagram: report("instagram"), events };
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
}
