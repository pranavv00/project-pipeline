import { DAY, detectSensitive, type VideoId } from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  getBrandBySlug,
  getVideo,
  listBrandStyles,
  listVideos,
  tryLockTopic,
  setVideoProgress,
} from "@studio/db";
import { withRetries, type RetryPolicy } from "../local";
import type { Runtime } from "../runtime";
import { createProductionActivities, type ProductionOptions } from "./activities";
import { produceVideo } from "./orchestration";
import type { ProductionResult } from "./types";

interface LocalOptions extends ProductionOptions {
  brandSlug: string;
  videoId?: VideoId;
  topic?: string;
  retry?: RetryPolicy;
}
const running = new Map<VideoId, Promise<ProductionResult>>();

/** Select an approved video or record an operator topic and run the retrying local workflow. */
export async function runProduction(rt: Runtime, options: LocalOptions): Promise<ProductionResult> {
  const { db, clock } = rt;
  const brand = await getBrandBySlug(db, options.brandSlug);
  if (!brand) throw new Error("Unknown brand " + options.brandSlug);
  if (brand.paused) throw new Error("Brand is paused");
  let videoId = options.videoId;
  if (options.topic !== undefined) {
    if (videoId) throw new Error("Choose either --video or --topic");
    const topic = options.topic.trim();
    if (!topic) throw new Error("Provide a topic");
    const styles = await listBrandStyles(db, brand.id);
    const style = styles.find((s) => s.spec.format === "short") ?? styles[0];
    if (!style) throw new Error("Brand has no style");
    const at = clock.now();
    const sensitive = detectSensitive(topic).length > 0;
    const [embedding] = await rt.embedder.embed([topic]);
    if (!embedding) throw new Error("No topic embedding");
    const opened = await createVideo(
      db,
      { brandId: brand.id, topic, styleId: style.id, sensitive, topicEmbedding: embedding },
      { actor: "operator", at },
    );
    videoId = opened.videoId;
    const topicKey = topic
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
    const lock = await tryLockTopic(db, {
      brandId: brand.id,
      videoId,
      topicKey,
      embedding,
      now: at,
      expiresAt: new Date(at.getTime() + DAY),
    });
    if (sensitive || (!lock.acquired && !lock.holder.sameBrand)) {
      const reason = sensitive ? "sensitive_topic" : "stage_failed";
      const detail = sensitive
        ? "Sensitive topic requires operator review"
        : "Another brand holds this topic";
      await applyVideoEvent(
        db,
        videoId,
        { type: "escalated", reason },
        { actor: "operator", idempotencyKey: "operator:hold", at, detail },
      );
      await setVideoProgress(db, { videoId, stage: "needs_human", activity: detail, at });
      return { videoId, state: "needs_human", reason, detail };
    }
    await applyVideoEvent(
      db,
      videoId,
      { type: "topic_approved" },
      { actor: "operator", idempotencyKey: "operator:approve", at },
    );
  } else {
    const video = videoId
      ? await getVideo(db, videoId)
      : (await listVideos(db, { brandId: brand.id, states: ["approved"] }))[0];
    if (!video || video.brandId !== brand.id)
      throw new Error("No matching approved video for " + brand.slug);
    if (!["approved", "scripted", "planned", "rendered"].includes(video.state))
      throw new Error("Cannot produce a video in " + video.state);
    videoId = video.id;
  }
  options.onStage?.("Video " + videoId);
  const existing = running.get(videoId);
  if (existing) return existing;
  const task = produceVideo(withRetries(createProductionActivities(rt, options), options.retry), {
    videoId,
  });
  running.set(videoId, task);
  try {
    return await task;
  } finally {
    running.delete(videoId);
  }
}
