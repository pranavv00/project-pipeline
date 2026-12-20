import { stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Script, type Clock, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  applyVideoEvent,
  createVideo,
  migrate,
  openEmbedded,
  saveArtifact,
  seedDemo,
} from "@studio/db";
import { DiskStore } from "@studio/storage";
import { temporary } from "../../../media/src/ffmpeg/run";
import { createRuntime, type Runtime } from "../runtime";
import { runReview, type ReviewOptions } from "./activities";

// Recorded cards and captioned clips made with https://imagemagick.org/command-line-options/
// and https://ffmpeg.org/ffmpeg.html. Only the isolated fixture run substitutes these covers.
const recording = (file: string) => fileURLToPath(new URL("./recordings/" + file, import.meta.url));
export const demoOptions: ReviewOptions = {
  thumbnails: () => Promise.resolve([0, 1, 2].map((i) => recording(i + ".png"))),
};

/** Rebuild the same three scenes with one changed claim, caption and rendered card. */
export async function demoRender(rt: Runtime, videoId: VideoId, value: 50 | 90) {
  const { db, clock, store } = rt;
  const sourceUrl = "https://kestrel.example/release";
  const text = `Kestrel cut rates by ${value}%`;
  const script = Script.parse({
    language: "en",
    styleSlug: "news-in-24-hours",
    workingTitle: "Kestrel pricing",
    sources: [{ url: sourceUrl, title: "Hosted pricing", publisher: "Kestrel Labs" }],
    lines: [
      { id: "L1", beat: "hook", text: "Kestrel pricing" },
      {
        id: "L2",
        beat: "rate",
        text,
        claims: [{ text, sourceUrl, figure: { label: "Price cut", value, unit: "%" } }],
      },
      { id: "L3", beat: "end", text: "Check your usage" },
    ],
  });
  const base = { videoId, createdBy: "demo" };
  const options = { actor: "demo", at: clock.now() };
  await saveArtifact(db, { ...base, kind: "script", content: script });
  await applyVideoEvent(db, videoId, { type: "script_written" }, options);
  const scenes = ["headline_card", "stat_callout", "end_card"].map((component, i) => ({
    id: "S" + (i + 1),
    component,
    lineIds: ["L" + (i + 1)],
    props: {},
  }));
  await saveArtifact(db, {
    ...base,
    kind: "scene_plan",
    content: { styleSlug: script.styleSlug, scenes },
  });
  await applyVideoEvent(db, videoId, { type: "scenes_planned" }, options);
  const timings = scenes.map((s, i) => ({
    sceneId: s.id,
    startMs: i * 2000,
    endMs: (i + 1) * 2000,
  }));
  await saveArtifact(db, {
    ...base,
    kind: "captions",
    content: script.lines.map((l, i) => ({ ...timings[i], text: l.text })),
  });
  const file = recording(value + ".mp4");
  const storageKey = videoId + "/" + value + ".mp4";
  await store.putFile(storageKey, file);
  await saveArtifact(db, {
    ...base,
    kind: "render",
    variant: "9:16",
    storageKey,
    meta: { styleVersion: "news-v1" },
    content: {
      aspect: "9:16",
      storageKey,
      width: 360,
      height: 640,
      fps: 30,
      durationMs: 6000,
      videoCodec: "h264",
      audioCodec: "aac",
      sizeBytes: (await stat(file)).size,
      loudnessLufs: -14.75,
      scenes: timings,
    },
  });
  await applyVideoEvent(db, videoId, { type: "render_completed" }, options);
}

/** Never change the operator's autonomy mode or create a publishable demo in their database. */
export async function reviewDemo(clock: Clock) {
  return temporary(async (dir) => {
    const db = await openEmbedded();
    try {
      await migrate(db);
      await seedDemo(db);
      await db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [DEMO_BRAND_ID]);
      const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
      const options = { actor: "demo", at: clock.now() };
      const { videoId } = await createVideo(
        db,
        { brandId: DEMO_BRAND_ID, topic: "Kestrel pricing" },
        options,
      );
      await applyVideoEvent(db, videoId, { type: "topic_approved" }, options);
      await demoRender(rt, videoId, 90);
      const blocked = await runReview(rt, videoId, demoOptions);
      if (blocked.to !== "writer")
        throw new Error("Expected writer send-back: " + JSON.stringify(blocked));
      await demoRender(rt, videoId, 50);
      const fixed = await runReview(rt, videoId, demoOptions);
      if (fixed.state !== "reviewed")
        throw new Error("Corrected review failed: " + JSON.stringify(fixed));
      return { blocked, fixed };
    } finally {
      await db.close();
    }
  });
}
