import { failure, type Diagnostics } from "../pipeline/failure";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { z } from "zod";
import {
  AgentOutputError,
  AgentUnavailableError,
  OverBudgetError,
  draftPackage,
  reviewVideo,
} from "@studio/agents";
import {
  type BrandId,
  copyHost,
  copyProblem,
  DesignTokens,
  ReviewAnswer,
  redact,
  MAX_REWORKS,
  VideoPackage,
  detectSensitive,
  failedChecks,
  isOwnLabel,
  routeReview,
  winningTitle,
  type PackageDraft,
  type RenderedVideo,
  type Script,
  type VideoId,
  type VideoEvent,
  type HoldReason,
} from "@studio/core";
import {
  applyVideoEvent,
  getBrand,
  getLatestArtifact,
  getVideo,
  getVideoPosition,
  listReviews,
  markVideoFlagged,
  saveArtifact,
  saveReview,
  type Db,
  type Queryable,
} from "@studio/db";
import { marker, prepareDelivery } from "@studio/publisher/contracts";
import { temporary } from "@studio/media/ffmpeg";
import { loadTokens, renderThumbnails } from "@studio/render/thumbnails";
import { beatFrameTimes, extractFrames } from "../footage/frames";
import { withRetries } from "../local";
import type { Runtime } from "../runtime";
import {
  checkEvidence,
  checkFootageEvidence,
  offlineSources,
  unspokenNumber,
  type SourceReader,
} from "./checks";
import { inspectMedia } from "./media";
import { evidence, lastOrders } from "./inputs";
import { livePages, relevantText } from "./pages";
import { reviewRendered } from "./orchestration";
import type { ReviewActivities, ReviewInput, ReviewResult, Packaged, Assessment } from "./types";

/** Set in a package artifact's meta when no packager answered and the package was assembled from the script. */
export const FALLBACK_MARKER = "packagerFallback";

/** True when the video's newest package was built by the packager's offline fallback. */
export async function packagedByFallback(db: Queryable, videoId: VideoId): Promise<boolean> {
  return (await getLatestArtifact(db, videoId, "package"))?.meta[FALLBACK_MARKER] === true;
}

export interface ReviewOptions {
  readSource?: SourceReader;
  thumbnails?: typeof renderThumbnails;
  inspect?: typeof inspectMedia;
}

/** Why the reviewer sent the last package back, when it packaged these same renders. */
async function packageComplaint(db: Queryable, videoId: VideoId, signature: string) {
  const review = (await listReviews(db, videoId)).at(-1);
  if (review?.sendBackTo !== "packager") return undefined;
  const pkg = await getLatestArtifact(db, videoId, "package");
  return pkg?.meta.signature === signature ? review.summary : undefined;
}

async function latestEvent(db: Queryable, videoId: VideoId) {
  const { rows } = await db.query<{ id: number }>(
    "SELECT id FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
    [videoId],
  );
  if (!rows[0]) throw new Error("Unknown video");
  return rows[0].id;
}

// https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE
// Join the existing transaction so evidence, state changes and flags commit together.
function atomic<T>(db: Db, videoId: VideoId, work: (tx: Db) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM videos WHERE id=$1 FOR UPDATE", [videoId]);
    return work({ ...tx, driver: db.driver, close: async () => {}, transaction: (fn) => fn(tx) });
  });
}

async function current(db: Queryable, videoId: VideoId): Promise<ReviewResult> {
  const video = await getVideo(db, videoId);
  if (!video) throw new Error("Unknown video");
  return {
    state: video.state,
    detail: video.stateDetail ?? "No pending review for this attempt.",
    ...(video.holdReason ? { hold: video.holdReason } : {}),
  };
}

// Hash the stored JSONB projection at both reads, including every thumbnail and render reference.
// https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
function packageHash(content: unknown) {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

// YouTube refuses a description over 5,000 bytes, and the delivery reference still has to fit.
// https://developers.google.com/youtube/v3/docs/videos#snippet.description
const MAX_DESCRIPTION_BYTES = 4900;

/** Summary, a film's chapter times, every source, and hashtags. Source titles go first when space is short. */
export function describeVideo(
  draft: Pick<PackageDraft, "summary" | "hashtags">,
  script: Script,
  media: readonly RenderedVideo[],
): string[] {
  // A source's own title or a chapter title is published only when it is safe to publish.
  const times = script.chapters?.some((c) => copyProblem(c.title))
    ? []
    : chapterTimes(script, media.find((m) => m.aspect === "16:9")?.scenes ?? []);
  const build = (credits: string[]) => [
    draft.summary,
    ...(times.length ? [times.join("\n")] : []),
    ...credits,
    draft.hashtags.join(" "),
  ];
  const full = build(
    script.sources.map((s) =>
      copyProblem(s.title, [copyHost(s.url)]) ? s.url : s.title + " — " + s.url,
    ),
  );
  const short = build([script.sources.map((s) => s.url).join("\n")]);
  const fits = [full, short].find(
    (parts) => Buffer.byteLength(parts.join("\n\n")) <= MAX_DESCRIPTION_BYTES,
  );
  if (!fits) throw new z.ZodError([]);
  return fits;
}

/** A film's chapter list for YouTube, which needs three or more, from 0:00, each ten seconds or longer. */
function chapterTimes(script: Script, scenes: RenderedVideo["scenes"]): string[] {
  const starts = (script.chapters ?? []).flatMap((chapter) => {
    const line = script.lines.findIndex((l) => l.chapterId === chapter.id);
    // Scene ids are the line ids with their own letter, so the first line names the first scene.
    const id = script.lines[line]?.id.replace("L", "S");
    const scene = scenes.find((s) => s.sceneId === id);
    return scene ? [{ title: chapter.title, at: scene.startMs }] : [];
  });
  const kept = starts.filter(({ at }, i) => {
    const next = starts[i + 1]?.at ?? scenes.at(-1)!.endMs;
    return next - at >= 10_000;
  });
  if (kept.length < 3) return [];
  return kept.map(({ title, at }, i) => {
    const seconds = i ? Math.floor(at / 1000) : 0;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} ${title}`;
  });
}

/** Bind object storage, agent budgets, machine checks and transactional review writes. */
export function createReviewActivities(rt: Runtime, options: ReviewOptions = {}): ReviewActivities {
  const { db, agents, clock, store } = rt;
  function forBrand(brandId: BrandId, script?: Pick<Script, "chapters">): Runtime["agents"] {
    const scope = { brandId, chapters: script?.chapters?.length };
    return {
      mode: agents.mode,
      run: (request) => agents.run({ ...request, scope: { ...request.scope, ...scope } }),
    };
  }
  // Never "fixture" for a live review, since that word marks a recorded one.
  const reviewedBy = (model: string | undefined) =>
    agents.mode === "fixture" ? "fixture" : (model ?? "unknown model");
  // A live writer cites real pages. Recorded scripts cite recorded ones.
  const readSource = options.readSource ?? (agents.mode === "live" ? livePages : offlineSources);
  const thumbnails = options.thumbnails ?? renderThumbnails;
  const inspect = options.inspect ?? inspectMedia;
  async function move(tx: Db, input: ReviewInput, event: VideoEvent, detail: string) {
    const { position } = await applyVideoEvent(tx, input.videoId, event, {
      actor: event.type === "package_built" ? "packager" : "reviewer",
      at: clock.now(),
      detail,
      idempotencyKey: `review:${input.eventId}:${event.type}`,
    });
    return position.state;
  }
  async function hold(
    tx: Db,
    input: ReviewInput,
    reason: HoldReason,
    detail: string,
    { stack, service }: Diagnostics = {},
  ): Promise<ReviewResult> {
    if (reason === "budget_exceeded") await markVideoFlagged(tx, input.videoId);
    const action = { type: "escalated" as const, reason, stack, service };
    const state = await move(tx, input, action, detail);
    return { state, hold: reason, detail };
  }
  async function assess({ videoId, packageId }: Packaged, dir: string): Promise<Assessment> {
    const pkg = await getLatestArtifact(db, videoId, "package");
    const data = await evidence(db, videoId);
    const video = await getVideo(db, videoId);
    if (!video || !data || pkg?.id !== packageId || pkg.meta.signature !== data.signature)
      return { hold: "stage_failed", detail: "Production changed. Rebuild the package." };
    if (rt.config.publishMode === "live" && agents.mode !== "live")
      return {
        hold: "reviewer_unavailable",
        detail: "Live publishing requires an independent live review.",
      };
    const p = VideoPackage.parse(pkg.content);
    for (const platform of ["instagram", "youtube"] as const) {
      const ref = p.renders[platform];
      const actual = data.renders[platform];
      if (
        ref?.id !== actual?.id ||
        ref?.version !== actual?.version ||
        ref?.aspect !== actual?.aspect
      )
        return { hold: "stage_failed", detail: "Package references a different render." };
    }
    const { title, description, caption, tags, hashtags } = p;
    const stripMarker = (value: string, channel: "instagram" | "youtube") => {
      const suffix = marker(videoId + ":" + channel);
      return value.endsWith(suffix) ? value.slice(0, -suffix.length) : value;
    };
    const cleanCaption = stripMarker(caption, "instagram");
    const cleanDescription = stripMarker(description, "youtube");
    // What the number checks read: our copy, without the channel's own name as a tag.
    const channel = (await getBrand(db, video.brandId))?.name;
    const claims = (text: string) =>
      text.replace(/#[\p{L}\p{M}\p{N}_]+/gu, (tag) => (isOwnLabel(tag, channel) ? "" : tag));
    const checkedCopy = {
      caption: claims(cleanCaption),
      description: claims(cleanDescription),
      tags: tags.filter((tag) => !isOwnLabel(tag, channel)),
      hashtags: hashtags.filter((tag) => !isOwnLabel(tag, channel)),
    };
    if (data.origin === "footage") {
      const invented = unspokenNumber(data.transcript, [
        ...data.onScreen,
        ...data.captions,
        title,
        checkedCopy.description,
        checkedCopy.caption,
        ...checkedCopy.tags,
        ...checkedCopy.hashtags,
        ...p.thumbnails,
      ]);
      if (invented !== null) {
        return {
          hold: "stage_failed",
          detail: `"${invented}" is shown but was never said. Rebuild the plan or the package so every number on screen and in the copy is one the speaker said.`,
        };
      }
      const { quality } = await inspect(store, data.media, dir);
      const frames: string[] = [];
      for (const render of data.media) {
        const subDir = join(dir, "review-" + render.aspect.replace(":", "x"));
        await mkdir(subDir, { recursive: true });
        const file = join(subDir, "video.mp4");
        await store.getToFile(render.storageKey, file);
        const times = beatFrameTimes(
          { cutaways: data.plan.cutaways, cutDurationMs: data.plan.cut.cutDurationMs },
          render.scenes,
        );
        const extracted = await extractFrames(file, times, subDir, 640);
        frames.push(...extracted.map((e) => e.path));
      }
      const covers = await Promise.all(
        p.thumbnailKeys.map(async (key, i) => {
          const path = join(dir, `cover-${i}.png`);
          await store.getToFile(key, path);
          return { text: p.thumbnails[i]!, path };
        }),
      );
      const { answer, model } = await reviewVideo(forBrand(video.brandId), videoId, {
        origin: "footage",
        video: { frames, captions: data.captions, onScreen: data.onScreen },
        package: {
          title,
          description: cleanDescription,
          caption: cleanCaption,
          tags,
          hashtags,
          thumbnails: covers,
        },
        transcript: {
          text: data.transcript,
          declaration: `These are the operator's own words, in a clip they filmed and declared as theirs on ${data.declaration.declaredAt} (file ${data.declaration.fileName}).`,
        },
      });
      const checked = checkFootageEvidence(ReviewAnswer.parse(redact(answer)), quality);
      const sensitive =
        detectSensitive(
          video.topic,
          data.transcript,
          ...data.captions,
          ...data.onScreen,
          title,
          description,
          caption,
          ...tags,
          ...hashtags,
          ...p.thumbnails,
        ).length > 0;
      return {
        answer: checked,
        packageHash: packageHash(pkg.content),
        sensitive,
        reviewer: reviewedBy(model),
      };
    }
    const sources = [];
    for (const source of data.script.sources) {
      const page = await readSource(source.url);
      if (!page?.trim())
        return { hold: "reviewer_unsure", detail: "Missing evidence for " + source.url };
      sources.push({ ...source, page });
    }
    const { frames, quality } = await inspect(store, data.media, dir);
    const covers = await Promise.all(
      p.thumbnailKeys.map(async (key, i) => {
        const path = join(dir, `cover-${i}.png`);
        await store.getToFile(key, path);
        return { text: p.thumbnails[i]!, path };
      }),
    );
    const { answer, model } = await reviewVideo(forBrand(video.brandId, data.script), videoId, {
      video: { frames, captions: data.captions, onScreen: data.onScreen },
      package: {
        title,
        description: cleanDescription,
        caption: cleanCaption,
        tags,
        hashtags,
        thumbnails: covers,
      },
      // The checks below read whole pages. The reviewer reads the parts that matter.
      sources: sources.map((s) => ({
        ...s,
        page: relevantText(
          s.page,
          data.script.lines.flatMap((l) =>
            l.claims.filter((c) => c.sourceUrl === s.url).map((c) => c.text),
          ),
        ),
      })),
    });
    const checked = checkEvidence(ReviewAnswer.parse(redact(answer)), {
      // The delivery reference is a digest, not a numeric claim.
      package: {
        ...p,
        ...checkedCopy,
      },
      ...data,
      pages: new Map(sources.map((s) => [s.url, s.page])),
      quality,
      history: await lastOrders(db, video.brandId, videoId),
      brandName: channel,
    });
    const sensitive =
      detectSensitive(
        video.topic,
        ...data.captions,
        ...data.onScreen,
        title,
        description,
        caption,
        ...tags,
        ...hashtags,
        ...p.thumbnails,
      ).length > 0;
    return {
      answer: checked,
      packageHash: packageHash(pkg.content),
      sensitive,
      reviewer: reviewedBy(model),
    };
  }
  return {
    async buildPackage(input) {
      const { videoId, eventId } = input;
      if (input.failure) {
        const detail = input.failure;
        return atomic(db, videoId, async (tx) => {
          if ((await latestEvent(tx, videoId)) !== eventId) return current(tx, videoId);
          const { state } = await getVideoPosition(tx, videoId);
          if (state !== "rendered" && state !== "packaged") return current(tx, videoId);
          return hold(tx, input, "stage_failed", detail, input);
        });
      }
      const video = await getVideo(db, videoId);
      if (video?.state === "packaged") {
        return atomic(db, videoId, async (tx) => {
          const latest = await latestEvent(tx, videoId);
          const currentVideo = await getVideoPosition(tx, videoId);
          if (currentVideo?.state !== "packaged") return current(tx, videoId);
          const pkg = await getLatestArtifact(tx, videoId, "package");
          if (!pkg)
            return hold(tx, { videoId, eventId: latest }, "stage_failed", "Missing package.");
          // A human can request a second opinion. An old pass must never authorize
          // this attempt if the new reviewer is unavailable.
          if (currentVideo.reviewOnFile) {
            const { artifact } = await saveArtifact(tx, {
              videoId,
              kind: "package",
              content: pkg.content,
              meta: pkg.meta,
              createdBy: "packager",
              idempotencyKey: "reassess:" + latest,
            });
            return { videoId, eventId: latest, packageId: artifact.id };
          }
          return { videoId, eventId: latest, packageId: pkg.id };
        });
      }
      if (video?.state !== "rendered" || eventId !== (await latestEvent(db, videoId)))
        return current(db, videoId);
      const stop = (reason: HoldReason, detail: string, diagnostics?: Diagnostics) =>
        atomic(db, videoId, async (tx) =>
          (await latestEvent(tx, videoId)) === eventId
            ? hold(tx, input, reason, detail, diagnostics)
            : current(tx, videoId),
        );
      try {
        const brand = await getBrand(db, video.brandId);
        const data = await evidence(db, videoId);
        if (!brand || !data) return stop("stage_failed", "Missing production artifacts.");
        const { draft, fallback } = await draftPackage(
          forBrand(brand.id, data.origin === "footage" ? undefined : data.script),
          videoId,
          data.origin === "footage" ? data.narration : data.script,
          brand.name,
          await packageComplaint(db, videoId, data.signature),
        );
        // A generated video's covers use the look its scenes were planned with.
        const planned = (await getLatestArtifact(db, videoId, "scene_plan"))?.meta.tokens;
        const tokens = planned
          ? DesignTokens.parse(planned)
          : loadTokens(brand.profile.designTokens);
        const keys = await temporary(async (dir) => {
          const files = await thumbnails(tokens, draft.thumbnails, dir);
          return Promise.all(
            files.map(async (file, i) => {
              const bytes = await readFile(file);
              const key = `${videoId}/covers/${i}-${createHash("sha256").update(bytes).digest("hex")}.png`;
              await store.put(key, bytes, { contentType: "image/png" });
              return key;
            }),
          );
        });
        const caption = [draft.summary, draft.hashtags.join(" ")].join("\n\n");
        const description = (
          data.origin === "footage"
            ? [draft.summary, draft.hashtags.join(" ")]
            : describeVideo(draft, data.script, data.media)
        ).join("\n\n");
        const delivery = prepareDelivery(videoId, {
          title: winningTitle(draft),
          caption,
          description,
          tags: draft.tags,
          styleVersion: data.styleVersion,
          thumbnailKey: keys[0]!,
          renders: data.renders,
        });
        const content = VideoPackage.parse({
          ...draft,
          ...delivery,
          thumbnailKeys: keys,
          renders: data.renders,
        });
        return await atomic(db, videoId, async (tx) => {
          if ((await latestEvent(tx, videoId)) !== eventId) return current(tx, videoId);
          if ((await evidence(tx, videoId))?.signature !== data.signature)
            return hold(tx, input, "stage_failed", "Render changed during packaging.");
          const base = { videoId, createdBy: "packager" };
          for (const [i, storageKey] of keys.entries())
            await saveArtifact(tx, {
              ...base,
              kind: "thumbnail",
              storageKey,
              variant: String(i + 1),
              content: { text: draft.thumbnails[i] },
              idempotencyKey: `cover:${eventId}:${i}`,
            });
          const { artifact } = await saveArtifact(tx, {
            ...base,
            kind: "package",
            content,
            // The marker travels with every copy of this package's meta, so review and inbox can say so.
            meta: { signature: data.signature, ...(fallback ? { [FALLBACK_MARKER]: true } : {}) },
            idempotencyKey: "package:" + eventId,
          });
          await move(tx, input, { type: "package_built" }, content.title);
          return { videoId, eventId: await latestEvent(tx, videoId), packageId: artifact.id };
        });
      } catch (e) {
        const stopped = (reason: HoldReason, sentence: string) => {
          const problem = failure(e, sentence);
          return stop(reason, problem.detail, problem);
        };
        rt.log.info("packaging failed", {
          videoId,
          error: failure(e).detail,
        });
        if (e instanceof OverBudgetError)
          return stopped("budget_exceeded", "Packaging budget exceeded.");
        if (
          e instanceof AgentOutputError ||
          e instanceof z.ZodError ||
          e instanceof AgentUnavailableError
        )
          return stopped("stage_failed", "Unable to build a valid package.");
        throw e;
      }
    },
    async assessVideo(input) {
      const { eventId, packageId } = input;
      const cached = async () =>
        (
          await db.query<{ assessment: Assessment }>(
            "SELECT assessment FROM review_assessments WHERE event_id=$1 AND package_id=$2",
            [eventId, packageId],
          )
        ).rows[0]?.assessment;
      const recorded = await cached();
      if (recorded) return recorded;
      let result: Assessment;
      try {
        result = await temporary((dir) => assess(input, dir));
      } catch (e) {
        rt.log.info("review failed", {
          videoId: input.videoId,
          error: failure(e).detail,
        });
        if (e instanceof OverBudgetError)
          result = { hold: "budget_exceeded", ...failure(e, "Reviewer budget exceeded.") };
        else if (e instanceof AgentUnavailableError)
          result = {
            hold: "reviewer_unavailable",
            ...failure(e, "Independent reviewer unavailable."),
          };
        else if (e instanceof AgentOutputError || e instanceof z.ZodError)
          result = {
            hold: "reviewer_unsure",
            ...failure(e, "Incomplete or invalid review evidence."),
          };
        else throw e;
      }
      await db.query(
        "INSERT INTO review_assessments(event_id,package_id,assessment) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING",
        [eventId, packageId, JSON.stringify(result)],
      );
      return (
        (await cached()) ?? { hold: "stage_failed", detail: "Package replaced during review." }
      );
    },
    async recordAndRoute(input, assessment) {
      const { videoId, eventId, packageId } = input;
      return atomic(db, videoId, async (tx) => {
        if ((await latestEvent(tx, videoId)) !== eventId) return current(tx, videoId);
        // The activity payload alone is never evidence of an independent pass.
        const checkpoint = await tx.query(
          `SELECT 1 FROM review_assessments WHERE event_id=$1 AND package_id=$2
             AND assessment=$3::jsonb`,
          [eventId, packageId, JSON.stringify(assessment)],
        );
        if (!checkpoint.rows.length)
          return hold(tx, input, "stage_failed", "Missing or mismatched independent assessment.");
        if ("hold" in assessment)
          return hold(tx, input, assessment.hold, assessment.detail, assessment);
        if (rt.config.publishMode === "live" && assessment.reviewer === "fixture")
          return hold(
            tx,
            input,
            "reviewer_unavailable",
            "Live publishing requires an independent live review.",
          );
        const video = (await getVideo(tx, videoId))!;
        const brand = (await getBrand(tx, video.brandId))!;
        // Keep the reviewed content stable until the verdict commits.
        // The edit trigger preserves the bytes, so the hash alone cannot detect an attempted edit.
        const locked = await tx.query<{ invalidated: boolean }>(
          "SELECT invalidated FROM artifacts WHERE id=$1 FOR SHARE",
          [packageId],
        );
        if (locked.rows[0]?.invalidated)
          return hold(tx, input, "stage_failed", "Package edited during review.");
        const pkg = await getLatestArtifact(tx, videoId, "package");
        if (
          pkg?.id !== packageId ||
          packageHash(pkg.content) !== assessment.packageHash ||
          pkg.meta.signature !== (await evidence(tx, videoId))?.signature
        )
          return hold(tx, input, "stage_failed", "Package or render replaced during review.");
        const { answer, sensitive } = assessment;
        const { scores, confident, thumbnail } = answer;
        const route = routeReview(scores, answer);
        const failed = failedChecks(scores);
        if (failed.length && !video.flagged) await markVideoFlagged(tx, videoId);
        const detail = failed.map((c) => c + ": " + scores[c].reason).join(" ") || answer.summary;
        const p = VideoPackage.parse(pkg.content);
        const thumbnailKey = p.thumbnailKeys[thumbnail - 1]!;
        // Selecting a different reviewed variant creates an immutable delivery version.
        const selected =
          thumbnailKey === p.thumbnailKey
            ? pkg
            : (
                await saveArtifact(tx, {
                  videoId,
                  kind: "package",
                  content: { ...p, thumbnailKey },
                  meta: pkg.meta,
                  createdBy: "packager",
                  idempotencyKey: "selection:" + eventId,
                })
              ).artifact;
        const attempt = ((await listReviews(tx, videoId)).at(-1)?.attempt ?? 0) + 1;
        const to = route.verdict === "send_back" ? route.to : undefined;
        const exhausted = to && video.reworkCount >= MAX_REWORKS;
        const verdict = !confident || exhausted ? "needs_human" : route.verdict;
        const saved = await saveReview(tx, {
          videoId,
          attempt,
          packageArtifactId: selected.id,
          scores,
          verdict,
          sendBackTo: to,
          summary: detail,
          reviewer: assessment.reviewer,
          mode: rt.config.publishMode,
          reviewerKind: assessment.reviewer === "fixture" ? "fixture" : "live",
          at: clock.now(),
        });
        if (!saved) throw new Error("Review attempt conflict");
        // Retain unsure scores for diagnosis without unlocking operator sign-off.
        if (confident) await move(tx, input, { type: "review_recorded" }, detail);
        else if ((await getVideoPosition(tx, videoId)).reviewOnFile) {
          // A second opinion inherits the old flag. Leave no signable current package.
          await saveArtifact(tx, {
            videoId,
            kind: "package",
            content: selected.content,
            meta: selected.meta,
            createdBy: "packager",
            idempotencyKey: "unsure:" + eventId,
          });
        }
        const reason = !confident
          ? "reviewer_unsure"
          : video.sensitive || sensitive
            ? "sensitive_topic"
            : exhausted
              ? "review_exhausted"
              : !to &&
                  (brand.autonomyMode === "approve_all" ||
                    (brand.autonomyMode === "approve_flagged" && video.flagged))
                ? "awaiting_approval"
                : undefined;
        if (reason) return { ...(await hold(tx, input, reason, detail)), attempt };
        const state = await move(
          tx,
          input,
          to ? { type: "review_sent_back", to } : { type: "review_passed" },
          detail,
        );
        return { state, detail, attempt, ...(to ? { to } : {}) };
      });
    },
  };
}

/** Run locally with the same activity contract and retry semantics as the worker. */
export async function runReview(rt: Runtime, videoId: VideoId, options: ReviewOptions = {}) {
  return reviewRendered(withRetries(createReviewActivities(rt, options)), {
    videoId,
    eventId: await latestEvent(rt.db, videoId),
  });
}
