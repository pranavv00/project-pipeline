import { basename, extname } from "node:path";
import {
  CraftReport,
  CutList,
  EditPlan,
  SourceClip,
  detectSensitive,
  type BrandId,
  type Language,
  type LookId,
  type IntakeRefusal,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  findVideoByEventKey,
  getBrand,
  getBrandBySlug,
  getLatestArtifact,
  getVideo,
  queueTransaction,
  saveArtifact,
  setVideoOrigin,
  type Queryable,
} from "@studio/db";
import { inspectClip, normaliseClip } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import { withRetries } from "../local";
import { pipelineActivities } from "../pipeline/activities";
import { videoPipeline, type PipelineResult } from "../pipeline/orchestration";
import type { WaitUntil } from "../publishing/types";
import type { ReviewOptions } from "../review/activities";
import type { Runtime } from "../runtime";
import { fileSha256, type FootageOptions } from "./activities";
import { EditSettings } from "./types";

export { IMPLEMENTED_REEL_LOOKS } from "@studio/render/reel";

export interface FootageRequest {
  brandSlug: string;
  /** The path the operator gave. */
  file: string;
  /** The operator's declaration. Intake refuses without it. */
  own: boolean;
  topic?: string;
  look?: LookId;
  language?: Language;
  lengthSec?: number;
}

export type IntakeResult =
  { ok: true; videoId: VideoId; created: boolean } | { ok: false; refusal: IntakeRefusal };

/** Refuse a clip that another brand in this workspace already has. The same video never goes to two brands. */
async function heldElsewhere(
  db: Queryable,
  brandId: BrandId,
  sha256: string,
): Promise<IntakeRefusal | undefined> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT b.name FROM artifacts a JOIN videos v ON v.id=a.video_id JOIN brands b ON b.id=v.brand_id
      WHERE a.kind='source_clip' AND a.content->'original'->>'sha256'=$1 AND b.id<>$2
        AND b.workspace_id=(SELECT workspace_id FROM brands WHERE id=$2)
        -- A video that ended without ever reaching a platform frees its clip.
        AND (v.state<>'failed' OR EXISTS (SELECT 1 FROM publications p WHERE p.video_id=v.id))
      LIMIT 1`,
    [sha256, brandId],
  );
  if (!rows[0]) return undefined;
  return {
    reason: "other_brand",
    detail: `${rows[0].name} already has this clip. One clip never becomes a video for two brands, so film a new one for this brand.`,
  };
}

/** Check, normalise and store a clip, then open its video as approved. The same file twice is one video. */
export async function startFootage(rt: Runtime, request: FootageRequest): Promise<IntakeResult> {
  if (!request.own) {
    return {
      ok: false,
      refusal: {
        reason: "not_a_local_file",
        detail: "Add --own to declare that you filmed this clip or own every right in it.",
      },
    };
  }
  const { db, store, clock } = rt;
  const brand = await getBrandBySlug(db, request.brandSlug);
  if (!brand) throw new Error("Unknown brand " + request.brandSlug);
  if (brand.paused) throw new Error("Brand is paused");

  const probe = await inspectClip(request.file);
  if ("reason" in probe) return { ok: false, refusal: probe };

  const sha = await fileSha256(request.file);
  const key = `footage:intake:${brand.id}:${sha}`;
  const existing = await findVideoByEventKey(db, key);
  if (existing) return { ok: true, videoId: existing, created: false };
  const taken = await heldElsewhere(db, brand.id, sha);
  if (taken) return { ok: false, refusal: taken };

  const ext = extname(request.file).toLowerCase() || ".bin";
  const storageKey = `footage/${brand.id}/${sha}/original${ext}`;
  const contentType = ext === ".mov" ? "video/quicktime" : "video/mp4";
  const normalised = await temporary(async (dir) => {
    const norm = await normaliseClip(request.file, probe, dir);
    const normalisedKey = `footage/${brand.id}/${sha}/normalised-${norm.sha256}.mp4`;
    await store.putFile(storageKey, request.file, { contentType });
    await store.putFile(normalisedKey, norm.storageKey, { contentType: "video/mp4" });
    return { ...norm, storageKey: normalisedKey };
  });

  const at = clock.now();
  const clip = SourceClip.parse({
    schemaVersion: 1,
    declaration: {
      ownFootage: true,
      declaredBy: "operator",
      declaredAt: at.toISOString(),
      fileName: basename(request.file),
    },
    original: { storageKey, sha256: sha, probe },
    normalised,
  });
  const settings = EditSettings.parse({
    language: request.language ?? "hinglish",
    look: request.look ?? null,
    lengthMs: request.lengthSec ? request.lengthSec * 1000 : null,
    aspects: ["9:16"],
  });
  const topic = request.topic?.trim() || basename(request.file, extname(request.file));

  return queueTransaction(db, async (tx): Promise<IntakeResult> => {
    const again = await findVideoByEventKey(tx, key);
    if (again) return { ok: true, videoId: again, created: false };
    // Another brand may have brought the same clip while this one was being normalised.
    const taken = await heldElsewhere(tx, brand.id, sha);
    if (taken) return { ok: false, refusal: taken };
    const opened = await createVideo(
      tx,
      { brandId: brand.id, topic, sensitive: detectSensitive(topic).length > 0 },
      { actor: "operator", at },
    );
    await setVideoOrigin(tx, opened.videoId, "footage");
    await saveArtifact(tx, {
      videoId: opened.videoId,
      kind: "source_clip",
      content: clip,
      storageKey: clip.original.storageKey,
      meta: { settings },
      createdBy: "operator",
      idempotencyKey: "footage:source-clip",
    });
    await applyVideoEvent(
      tx,
      opened.videoId,
      { type: "topic_approved" },
      { actor: "operator", idempotencyKey: key, at },
    );
    return { ok: true, videoId: opened.videoId, created: true };
  });
}

/** Run a video's pipeline from its state to reviewed or a hold. Schedules nothing. */
export async function runFootage(
  rt: Runtime,
  videoId: VideoId,
  options?: FootageOptions & { review?: ReviewOptions; wait?: WaitUntil },
): Promise<PipelineResult> {
  const video = await getVideo(rt.db, videoId);
  const brand = video ? await getBrand(rt.db, video.brandId) : undefined;
  const slug = brand?.slug ?? "<slug>";
  return videoPipeline(
    withRetries(pipelineActivities(rt, { footage: options, review: options?.review })),
    videoId,
    () =>
      Promise.resolve({
        state: "reviewed" as const,
        detail: `Ready to schedule: it will be scheduled by the next pnpm studio run-day --brand ${slug}`,
      }),
    options?.wait ?? (() => Promise.resolve(true)),
    options?.onStage,
  );
}

/** What the operator reads after a run: kept and removed time, look, hook, checks, where it stopped. */
export async function footageSummary(db: Queryable, videoId: VideoId): Promise<string[]> {
  const lines: string[] = [];
  const sec = (ms: number) => (ms / 1000).toFixed(2);

  const cutRow = await getLatestArtifact(db, videoId, "cut_list", "");
  if (cutRow) {
    const cut = CutList.parse(cutRow.content);
    const byReason = new Map<string, number>();
    for (const r of cut.removed) {
      byReason.set(r.why, (byReason.get(r.why) ?? 0) + (r.sourceEndMs - r.sourceStartMs));
    }
    const reasons = [...byReason.entries()]
      .filter(([, ms]) => ms > 0)
      .map(([why, ms]) => `${why} ${sec(ms)} s`)
      .join(", ");
    const removedMs = cut.sourceDurationMs - cut.cutDurationMs;
    lines.push(
      `Kept ${sec(cut.cutDurationMs)} s, removed ${sec(removedMs)} s${reasons ? ` (${reasons})` : ""}`,
    );
  }

  const planRow = await getLatestArtifact(db, videoId, "edit_plan");
  if (planRow) {
    const plan = EditPlan.parse(planRow.content);
    lines.push(`Look ${plan.look.id} (${plan.look.how}): ${plan.look.reason.slice(0, 160)}`);
    const chosen = plan.hook.candidates[plan.hook.chosen]!;
    lines.push(`Hook: "${chosen.firstWords}" (${chosen.total})`);
  }

  for (const [label, variant] of [
    ["Plan check", "plan"],
    ["Render check", "render:9:16"],
  ] as const) {
    const checkRow = await getLatestArtifact(db, videoId, "craft_check", variant);
    if (checkRow) {
      const report = CraftReport.parse(checkRow.content);
      if (report.passed) lines.push(`${label}: passed`);
      else {
        const rules = report.findings
          .filter((f) => f.severity === "fail")
          .map((f) => f.rule)
          .join(", ");
        lines.push(`${label}: failed: ${rules}`);
      }
    }
  }

  const video = await getVideo(db, videoId);
  if (video) {
    lines.push(
      `Stopped at ${video.state}: ${video.stateDetail ?? video.holdReason ?? video.state}`,
    );
  }
  return lines;
}
