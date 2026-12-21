import { VideoPackage, type Clock, type PublishMode } from "@studio/core";
import { applyVideoEvent, saveArtifact, saveReview, type Db } from "@studio/db";
import { createVideoAt, PASSING_SCORES } from "@studio/db/testing";
import { prepareDelivery } from "../src/contracts";

/** A complete reviewed package for mocked publisher and results tests. */
export async function reviewedVideo(db: Db, clock: Clock, size: number, mode: PublishMode) {
  const videoId = await createVideoAt(db, "rendered");
  const { artifact } = await saveArtifact(db, {
    videoId,
    kind: "render",
    variant: "9:16",
    storageKey: "demo.mp4",
    createdBy: "test",
    content: {
      aspect: "9:16",
      storageKey: "demo.mp4",
      width: 270,
      height: 480,
      fps: 30,
      durationMs: 4000,
      videoCodec: "h264",
      audioCodec: "aac",
      sizeBytes: size,
      loudnessLufs: -14,
      scenes: [],
    },
  });
  const ref = { aspect: "9:16", id: artifact.id, version: artifact.version } as const;
  const renders = { youtube: ref, instagram: ref };
  const content = VideoPackage.parse({
    ...prepareDelivery(videoId, {
      title: "Tech 0",
      description: "Tech news",
      tags: ["tech"],
      caption: "Tech news",
      thumbnailKey: "cover.jpg",
      styleVersion: "news-v1",
      renders,
    }),
    renders,
    summary: "Tech news",
    hashtags: ["#tech"],
    titles: Array.from({ length: 10 }, (_, i) => ({ title: "Tech " + i, score: 100 - i })),
    thumbnails: ["News", "Updates", "Highlights"],
    thumbnailKeys: ["cover.jpg", "a.jpg", "b.jpg"],
  });
  const pkg = await saveArtifact(db, { videoId, kind: "package", createdBy: "test", content });
  const options = { actor: "test", at: clock.now(), mode };
  await applyVideoEvent(db, videoId, { type: "package_built" }, options);
  await saveReview(db, {
    videoId,
    attempt: 1,
    packageArtifactId: pkg.artifact.id,
    scores: PASSING_SCORES,
    verdict: "pass",
    summary: "Test",
    reviewer: "test",
    mode,
    reviewerKind: mode === "live" ? "live" : "fixture",
    at: clock.now(),
  });
  await applyVideoEvent(db, videoId, { type: "review_recorded" }, options);
  await applyVideoEvent(db, videoId, { type: "review_passed" }, options);
  return videoId;
}
