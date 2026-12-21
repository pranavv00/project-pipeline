import { createHash } from "node:crypto";
import { brandDay } from "../research/activities";
import {
  RenderedVideo,
  DAY,
  detectSensitive,
  words,
  type VideoId,
  type VideoState,
  type HoldReason,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  queueTransaction,
  type Queryable,
  getBrandBySlug,
  getVideo,
  getLatestArtifact,
  listBrandStyles,
  listStyles,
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
  /** A library style to make the topic in. The brand's own short style when absent. */
  styleSlug?: string;
  retry?: RetryPolicy;
}
type LocalResult =
  | ProductionResult
  | {
      videoId: VideoId;
      state: Exclude<VideoState, "rendered" | "needs_human">;
      files: [];
      detail: string;
    }
  | { videoId: VideoId; state: "needs_human"; reason: HoldReason; detail: string };
const running = new Map<VideoId, Promise<LocalResult>>();

async function produceAttempt(
  rt: Runtime,
  options: LocalOptions,
  videoId: VideoId,
): Promise<LocalResult> {
  const { db } = rt;
  async function storedResult(): Promise<LocalResult> {
    const video = await getVideo(db, videoId);
    if (!video) throw new Error("Unknown video");
    const detail = video.stateDetail ?? "Video is already " + video.state;
    if (video.state === "needs_human")
      return { videoId, state: video.state, reason: video.holdReason!, detail };
    if (video.state === "rendered") {
      const files: RenderedVideo[] = [];
      for (const aspect of ["9:16", "16:9"]) {
        const artifact = await getLatestArtifact(db, videoId, "render", aspect);
        if (artifact) files.push(RenderedVideo.parse(artifact.content));
      }
      return { videoId, state: video.state, files };
    }
    return { videoId, state: video.state, files: [], detail };
  }
  const current = await storedResult();
  if (!["approved", "scripted", "planned"].includes(current.state)) return current;

  // Match the pipeline's durable boundary, including after a crash mid-repair.
  const { rows } = await db.query<NonNullable<ProductionOptions["repair"]>>(
    `SELECT id AS "eventId",to_state AS "from",coalesce(detail,'') AS detail FROM video_events
     WHERE video_id=$1 AND event->>'type' IN ('review_sent_back','human_released')
     AND to_state IN ('approved','scripted','planned')
     AND id > (SELECT min(id) FROM video_events WHERE video_id=$1 AND to_state='approved')
     ORDER BY id DESC LIMIT 1`,
    [videoId],
  );
  const acts = createProductionActivities(rt, { ...options, repair: rows[0] });
  await produceVideo(withRetries(acts, options.retry), { videoId });
  return storedResult();
}

/** Select an approved video or record an operator topic and run the retrying local workflow. */
export async function runProduction(rt: Runtime, options: LocalOptions): Promise<LocalResult> {
  const { db, clock } = rt;
  const brand = await getBrandBySlug(db, options.brandSlug);
  if (!brand) throw new Error("Unknown brand " + options.brandSlug);
  if (brand.paused) throw new Error("Brand is paused");
  let videoId = options.videoId;
  if (options.topic !== undefined) {
    if (videoId) throw new Error("Choose either --video or --topic");
    const topic = options.topic.trim();
    if (!topic) throw new Error("Provide a topic");
    const at = clock.now();
    // https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
    const normal = words(topic).join(" ") || topic.normalize("NFKC");
    const key =
      "operator:" +
      createHash("sha256")
        .update(
          JSON.stringify([
            brand.id,
            brandDay(at, brand),
            normal,
            ...(options.styleSlug ? [options.styleSlug] : []),
          ]),
        )
        .digest("hex");
    async function existingTopic(tx: Queryable) {
      const previous = await tx.query<{ video_id: VideoId }>(
        "SELECT video_id FROM video_events WHERE idempotency_key=$1",
        [key],
      );
      return previous.rows[0]?.video_id;
    }
    videoId = await existingTopic(db);
    if (!videoId) {
      const { styleSlug } = options;
      const styles = await (styleSlug ? listStyles(db) : listBrandStyles(db, brand.id));
      const style = styleSlug
        ? styles.find((s) => s.slug === styleSlug)
        : (styles.find((s) => s.spec.format === "short") ?? styles[0]);
      if (!style) throw new Error(styleSlug ? "Unknown style " + styleSlug : "Brand has no style");
      const sensitive = detectSensitive(topic).length > 0;
      const [embedding] = await rt.embedder.embed([topic]);
      if (!embedding) throw new Error("No topic embedding");
      // Check again under the lock without holding it through the embedding call.
      videoId = await queueTransaction(db, async (db) => {
        const previous = await existingTopic(db);
        if (previous) return previous;
        const opened = await createVideo(
          db,
          { brandId: brand.id, topic, styleId: style.id, sensitive, topicEmbedding: embedding },
          { actor: "operator", at },
        );
        const videoId = opened.videoId;
        const lock = await tryLockTopic(db, {
          brandId: brand.id,
          videoId,
          topic,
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
            { actor: "operator", idempotencyKey: key, at, detail },
          );
          await setVideoProgress(db, { videoId, stage: "needs_human", activity: detail, at });
          return videoId;
        }
        await applyVideoEvent(
          db,
          videoId,
          { type: "topic_approved" },
          { actor: "operator", idempotencyKey: key, at },
        );
        return videoId;
      });
    }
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
  const task = produceAttempt(rt, options, videoId);
  running.set(videoId, task);
  try {
    return await task;
  } finally {
    running.delete(videoId);
  }
}
