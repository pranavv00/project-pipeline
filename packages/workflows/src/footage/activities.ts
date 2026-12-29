import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import {
  AgentOutputError,
  NoOfflineScriptError,
  OverBudgetError,
  checkFrames,
  notesForRole,
  type SceneFrame,
} from "@studio/agents";
import {
  CraftReport,
  CutList,
  EditPlan,
  FrameCheck,
  FramingTrack,
  LOOKS,
  RenderedVideo,
  SourceClip,
  Transcript,
  analyseSpeech,
  buildEditPlan,
  checkCoverage,
  checkPlan,
  chooseLook,
  chooseWindow,
  detectSensitive,
  groupCaptions,
  reviseLook,
  speechStretches,
  toSrt,
  toWebVtt,
  type ComponentId,
  type Graphic,
  type VideoEvent,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  getBrand,
  getLatestArtifact,
  getVideo,
  getVideoProgress,
  saveArtifact,
  setVideoProgress,
} from "@studio/db";
import {
  NoWordsHeardError,
  WhisperCppTranscriber,
  checkRender,
  detectSilences,
  frameSpeaker,
  mixReelAudio,
  planCut,
  preflight,
  renderCut,
  type Destination,
  type Transcriber,
} from "@studio/media";
import { measureLoudness, muxAudio } from "@studio/media";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { renderReel, type ReelRenderer } from "@studio/render/driver";
import { IMPLEMENTED_REEL_LOOKS } from "@studio/render/reel";
import { failure } from "../pipeline/failure";
import type { Problem } from "../production/types";
import type { Runtime } from "../runtime";
import { beatFrameTimes, checkFrameSize, extractFrames } from "./frames";
import { FOOTAGE_SOUNDS, speechSpans, toMixerCues } from "./sound";
import { EditSettings, type FootageActivities } from "./types";

const GRAPHIC_COMPONENT: Record<Graphic, ComponentId> = {
  stat: "stat_callout",
  question: "headline_card",
  compare: "comparison",
  tiles: "bullet_list",
  list: "bullet_list",
  flow: "flow_chain",
  stamp: "verdict_stamp",
  accent: "headline_card",
  big_type: "headline_card",
};

export interface FootageOptions {
  /** Speech to text. Defaults to whisper.cpp with the model at WHISPER_MODEL. */
  transcriber?: Transcriber;
  /** Makes the reel renderer. Defaults to the Remotion worker; tests pass a fake. */
  reelRenderer?: () => ReelRenderer;
  /** Where reel beat checkpoints survive a crash. Defaults to ".studio/reel-chunks". */
  cacheDir?: string;
  /** The longest still picture a finished film may hold. Defaults to the craft rule's. */
  maxFrozenSec?: number;
  onStage?: (line: string) => void;
}

/** SHA-256 of a file, streamed. */
export async function fileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

interface AttemptRow {
  eventId: number;
  type: "review_sent_back" | "human_released";
  target: string | null;
  detail: string;
}

/** Bind the footage activities to the runtime, keeping files, agents and SQL out of orchestration. */
export function createFootageActivities(
  rt: Runtime,
  options: FootageOptions = {},
): FootageActivities {
  const { db, store, clock } = rt;
  const done = options.onStage ?? (() => {});

  async function attempt(videoId: VideoId) {
    const { rows } = await db.query<AttemptRow>(
      `SELECT id AS "eventId", event->>'type' AS type, event->>'to' AS target, coalesce(detail,'') AS detail
         FROM video_events
        WHERE video_id=$1 AND event->>'type' IN ('review_sent_back','human_released')
          AND to_state IN ('approved','scripted','planned')
          AND id > (SELECT min(id) FROM video_events WHERE video_id=$1 AND to_state='approved')
        ORDER BY id DESC LIMIT 1`,
      [videoId],
    );
    const row = rows[0];
    return { prefix: row ? `footage:repair-${row.eventId}:` : "footage:", row };
  }

  async function saved(videoId: VideoId, key: string) {
    const { rows } = await db.query<{
      id: string;
      content: unknown;
      meta: Record<string, unknown>;
      storageKey: string | null;
    }>(
      `SELECT id, content, meta, storage_key AS "storageKey" FROM artifacts WHERE video_id=$1 AND idempotency_key=$2`,
      [videoId, key],
    );
    return rows[0];
  }

  async function event(
    videoId: VideoId,
    action: VideoEvent,
    key: string,
    actor: string,
    detail?: string,
  ) {
    await applyVideoEvent(db, videoId, action, {
      actor,
      detail,
      idempotencyKey: key,
      at: clock.now(),
    });
  }

  async function progress(videoId: VideoId, stage: string, activity: string) {
    const previous = await getVideoProgress(db, videoId);
    if (previous?.stage !== stage || previous.activity !== activity) {
      await setVideoProgress(db, { videoId, stage, activity, at: clock.now() });
    }
  }

  async function clipOf(videoId: VideoId) {
    const artifact = await getLatestArtifact(db, videoId, "source_clip");
    if (!artifact) throw new Error("No source clip for " + videoId);
    return {
      clip: SourceClip.parse(artifact.content),
      settings: EditSettings.parse(artifact.meta.settings),
      id: artifact.id,
    };
  }

  async function local(storageKey: string, dir: string, name: string) {
    const path = join(dir, name);
    await store.getToFile(storageKey, path);
    return path;
  }

  const seconds = (ms: number) => (ms / 1000).toFixed(2);

  return {
    async start({ videoId }) {
      const video = await getVideo(db, videoId);
      if (!video) throw new Error("Unknown video " + videoId);
      if (video.state !== "approved" && video.state !== "scripted" && video.state !== "planned") {
        throw new Error("Cannot edit a video in " + video.state);
      }
      const { row } = await attempt(videoId);
      const released = row?.type === "human_released";
      if (row?.type === "review_sent_back" && row.target === "writer") {
        return {
          state: video.state,
          feedback: null,
          blocked:
            "The reviewer sent your words back: " +
            row.detail +
            " Only you can fix this. See the words with pnpm studio edit --video " +
            videoId +
            " --words, then correct them with pnpm studio edit --video " +
            videoId +
            " --correct <file>.",
          released,
        };
      }
      let feedback: string | null = null;
      if (row?.type === "review_sent_back") {
        feedback = row.detail;
      } else if (row?.type === "human_released") {
        const { rows } = await db.query<{ detail: string }>(
          `SELECT detail FROM video_events WHERE video_id=$1 AND id<=$2
           AND event->>'type'='review_sent_back' ORDER BY id DESC LIMIT 1`,
          [videoId, row.eventId],
        );
        feedback = rows[0]?.detail ?? null;
      }
      return {
        state: video.state,
        feedback,
        blocked: null,
        released,
      };
    },

    async prepare({ videoId, checkSensitive }) {
      const { prefix } = await attempt(videoId);
      const outcome = await temporary(async (dir) => {
        await progress(videoId, "editor", "Cutting the silences");
        const { clip, settings } = await clipOf(videoId);
        const normalised = await local(clip.normalised.storageKey, dir, "normalised.mp4");

        const cutKey = "footage:cut:" + clip.normalised.sha256;
        const savedCut = await saved(videoId, cutKey);
        let cut: CutList;
        let cutFile: string;
        if (savedCut) {
          cut = CutList.parse(savedCut.content);
          if (!savedCut.storageKey) throw new Error("Missing cut file key for " + videoId);
          cutFile = await local(savedCut.storageKey, dir, "cut.mp4");
        } else {
          const silences = await detectSilences(normalised);
          if (!Array.isArray(silences)) {
            return { ok: false as const, reason: "stage_failed" as const, detail: silences.detail };
          }
          const list = planCut({
            sourceDurationMs: clip.normalised.durationMs,
            sourceSha256: clip.normalised.sha256,
            silences,
          });
          if ("reason" in list) {
            return { ok: false as const, reason: "stage_failed" as const, detail: list.detail };
          }
          const verified = await renderCut(normalised, list, dir);
          cut = CutList.parse({ ...list, verified });
          cutFile = join(dir, "cut.mp4");
          const storageKey = `videos/${videoId}/footage/cut-${verified.outputSha256}.mp4`;
          await store.putFile(storageKey, cutFile, { contentType: "video/mp4" });
          await saveArtifact(db, {
            videoId,
            kind: "cut_list",
            createdBy: "editor",
            content: cut,
            storageKey,
            idempotencyKey: cutKey,
          });
          done(
            `Cut: kept ${seconds(cut.cutDurationMs)} s, removed ${seconds(cut.sourceDurationMs - cut.cutDurationMs)} s`,
          );
        }

        for (const aspect of settings.aspects) {
          const framingKey = `footage:framing:${clip.normalised.sha256}:${aspect}`;
          if (!(await saved(videoId, framingKey))) {
            const track = await frameSpeaker(normalised, aspect);
            await saveArtifact(db, {
              videoId,
              kind: "framing",
              variant: aspect,
              createdBy: "editor",
              content: track,
              idempotencyKey: framingKey,
            });
          }
        }

        const cutSha256 = cut.verified!.outputSha256;
        const existingTranscript = await getLatestArtifact(db, videoId, "transcript");
        let transcript: Transcript;
        if (
          existingTranscript &&
          existingTranscript.meta.cutSha256 === cutSha256 &&
          existingTranscript.meta.language === settings.language
        ) {
          transcript = Transcript.parse(existingTranscript.content);
        } else {
          await progress(videoId, "editor", "Transcribing");
          const transcriber = options.transcriber ?? new WhisperCppTranscriber();
          let raw: Transcript;
          try {
            raw = await transcriber.transcribe({
              cutFile,
              cutList: cut,
              language: settings.language,
            });
          } catch (error) {
            if (error instanceof NoWordsHeardError) {
              return { ok: false as const, reason: "stage_failed" as const, detail: error.message };
            }
            throw error;
          }
          const checked = checkCoverage(raw, speechStretches(cut));
          if (!checked.ok) {
            const hint =
              settings.language === "hinglish"
                ? ` If the speech is English, run pnpm studio edit --video ${videoId} again after bringing the clip with --language en.`
                : "";
            return {
              ok: false as const,
              reason: "stage_failed" as const,
              detail: checked.reason + hint,
            };
          }
          transcript = checked.transcript;
          await saveArtifact(db, {
            videoId,
            kind: "transcript",
            createdBy: "transcriber",
            content: transcript,
            meta: {
              cutSha256,
              language: settings.language,
              coverage: checked.coverage,
            },
            idempotencyKey: `footage:transcript:${cutSha256}:${settings.language}`,
          });
          done(
            `Transcript: ${transcript.words.length} words, coverage ${Math.round(checked.coverage * 100)}%`,
          );
        }

        if (checkSensitive) {
          const video = await getVideo(db, videoId);
          if (!video) throw new Error("Unknown video " + videoId);
          const found = detectSensitive(
            video.topic,
            transcript.words.map((w) => w.roman).join(" "),
          );
          if (video.sensitive || found.length) {
            return {
              ok: false as const,
              reason: "sensitive_topic" as const,
              detail:
                "The clip mentions a sensitive subject (" +
                found.join(", ") +
                "). Release it to approved if you still want it made.",
            };
          }
        }

        await event(videoId, { type: "script_written" }, prefix + "written", "transcriber");
        done("Transcript ready");
        return { ok: true as const };
      });
      return outcome;
    },

    async plan({ videoId, revision, feedback }) {
      const { prefix } = await attempt(videoId);
      const planKey = `${prefix}plan:${revision}`;
      const subtitlesKey = `${prefix}subtitles:${revision}`;
      const checkKey = `${prefix}plan-check:${revision}`;
      await progress(videoId, "editor", revision ? "Rebuilding the plan" : "Planning the edit");

      const savedPlanRow = await saved(videoId, planKey);
      const savedCheckRow = await saved(videoId, checkKey);
      if (savedPlanRow && savedCheckRow) {
        const report = CraftReport.parse(savedCheckRow.content);
        if (!report.passed) {
          const fails = report.findings.filter((f) => f.severity === "fail");
          return {
            ok: false,
            reason: "stage_failed",
            detail: `The plan broke ${fails.length} craft rule${fails.length === 1 ? "" : "s"}: ${fails.map((f) => `${f.rule} (${f.reason})`).join("; ")}`,
          };
        }
        const video = await getVideo(db, videoId);
        if (video?.state === "scripted") {
          await event(
            videoId,
            { type: "scenes_planned" },
            `${prefix}planned:${revision}`,
            "editor",
          );
        }
        return { ok: true };
      }

      return temporary(async (dir) => {
        const { clip, settings } = await clipOf(videoId);
        const fullCutRow = await getLatestArtifact(db, videoId, "cut_list", "");
        if (!fullCutRow) throw new Error("No cut list for " + videoId);
        const fullCut = CutList.parse(fullCutRow.content);
        const framing: FramingTrack[] = [];
        for (const aspect of settings.aspects) {
          const row = await getLatestArtifact(db, videoId, "framing", aspect);
          if (!row) throw new Error(`No ${aspect} framing for ${videoId}`);
          framing.push(FramingTrack.parse(row.content));
        }
        const transcriptRow = await getLatestArtifact(db, videoId, "transcript");
        if (!transcriptRow) throw new Error("No transcript for " + videoId);
        const transcript = Transcript.parse(transcriptRow.content);

        let analysis = analyseSpeech(transcript);
        let cut = fullCut;
        let words = transcript;

        if (settings.lengthMs !== null) {
          const w = chooseWindow(fullCut, transcript, settings.lengthMs, analysis);
          if (!w.ok) {
            return {
              ok: false as const,
              reason: "stage_failed" as const,
              detail: `${w.reason}. Bring the clip again with a longer --length, or without --length.`,
            };
          }
          if (w.cut.cutDurationMs !== fullCut.cutDurationMs) {
            // A correction can move the best opening, so the key names the window itself.
            const span = `${w.cut.kept[0]!.sourceStartMs}-${w.cut.kept.at(-1)!.sourceEndMs}`;
            const windowKey = `footage:cut-window:${clip.normalised.sha256}:${settings.lengthMs}:${span}`;
            const savedWindow = await saved(videoId, windowKey);
            if (savedWindow) {
              cut = CutList.parse(savedWindow.content);
            } else {
              const normalised = await local(clip.normalised.storageKey, dir, "normalised.mp4");
              const verified = await renderCut(normalised, w.cut, dir);
              cut = CutList.parse({ ...w.cut, verified });
              const storageKey = `videos/${videoId}/footage/cut-${verified.outputSha256}.mp4`;
              await store.putFile(storageKey, join(dir, "cut.mp4"), { contentType: "video/mp4" });
              await saveArtifact(db, {
                videoId,
                kind: "cut_list",
                variant: "window",
                createdBy: "editor",
                content: cut,
                storageKey,
                idempotencyKey: windowKey,
              });
            }
          }
          words = w.transcript;
          analysis = w.analysis;
        }

        const available = IMPLEMENTED_REEL_LOOKS;
        const previousPlan =
          revision > 0 ? await getLatestArtifact(db, videoId, "edit_plan") : undefined;
        const look =
          revision > 0 && previousPlan
            ? reviseLook(
                analysis,
                EditPlan.parse(previousPlan.content).look,
                available,
                revision,
                feedback,
              )
            : chooseLook(analysis, settings.look, available);
        const captions = groupCaptions(words, LOOKS[look.id].captions);
        const built = buildEditPlan({
          clip,
          cut,
          transcript: words,
          framing,
          analysis,
          look,
          captions,
          sounds: FOOTAGE_SOUNDS,
          revision,
          feedback,
        });
        if (!built.ok) {
          return {
            ok: false as const,
            reason: "stage_failed" as const,
            detail: `No plan can be built: ${built.reason}.`,
          };
        }

        await saveArtifact(db, {
          videoId,
          kind: "edit_plan",
          createdBy: "editor",
          content: built.plan,
          meta: { revision, feedback },
          idempotencyKey: planKey,
        });
        await saveArtifact(db, {
          videoId,
          kind: "subtitles",
          createdBy: "editor",
          content: { srt: toSrt(words), vtt: toWebVtt(words) },
          idempotencyKey: subtitlesKey,
        });
        const report = checkPlan(built.plan);
        await saveArtifact(db, {
          videoId,
          kind: "craft_check",
          variant: "plan",
          createdBy: "editor",
          content: report,
          idempotencyKey: checkKey,
        });
        if (!report.passed) {
          const fails = report.findings.filter((f) => f.severity === "fail");
          return {
            ok: false as const,
            reason: "stage_failed" as const,
            detail: `The plan broke ${fails.length} craft rule${fails.length === 1 ? "" : "s"}: ${fails.map((f) => `${f.rule} (${f.reason})`).join("; ")}`,
          };
        }

        const video = await getVideo(db, videoId);
        if (video?.state === "scripted") {
          await event(
            videoId,
            { type: "scenes_planned" },
            `${prefix}planned:${revision}`,
            "editor",
          );
        }
        const chosen = built.plan.hook.candidates[built.plan.hook.chosen]!;
        done(`Look ${look.id} (${look.how}): ${look.rule}`);
        done(`Hook: "${chosen.firstWords}" (${chosen.total})`);
        done("Plan check passed");
        return { ok: true as const };
      });
    },

    async render({ videoId }) {
      const planRow = await getLatestArtifact(db, videoId, "edit_plan");
      if (!planRow) throw new Error("No edit plan for " + videoId);
      const plan = EditPlan.parse(planRow.content);
      const files: RenderedVideo[] = [];

      for (const aspect of plan.aspects) {
        const renderKey = `footage:render:${planRow.id}:${aspect}`;
        const savedRender = await saved(videoId, renderKey);
        if (savedRender) {
          files.push(RenderedVideo.parse(savedRender.content));
          continue;
        }
        const outcome = await temporary(async (dir) => {
          const cutKey = `videos/${videoId}/footage/cut-${plan.cut.verified!.outputSha256}.mp4`;
          const cutFile = await local(cutKey, dir, "cut.mp4");
          const reportProgress = async (line: string) => {
            await progress(videoId, "editor", line);
            done(line);
          };
          const reel = await renderReel(
            {
              plan,
              cutFile,
              aspect,
              outDir: join(dir, "reel"),
              cacheDir: options.cacheDir ?? ".studio/reel-chunks",
              progress: reportProgress,
            },
            options.reelRenderer?.(),
          );
          const mix = await mixReelAudio({
            voice: cutFile,
            words: speechSpans(plan.transcript.words),
            cues: toMixerCues(plan.sounds),
            output: join(dir, "mix.wav"),
          });
          const picture = join(dir, "picture-nob.mp4");
          // muxAudio sets -use_editlist 0 (required by Instagram preflight). H.264 B-frames
          // from concatVideos trigger a 2-frame reorder shift that stretches AAC past 34 ms.
          await ffmpeg([
            "-v",
            "error",
            "-i",
            reel.file,
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-bf",
            "0",
            "-pix_fmt",
            "yuv420p",
            "-an",
            picture,
          ]);
          const final = join(dir, "final.mp4");
          await muxAudio(picture, mix.output, final);

          const targets: Destination[] =
            aspect === "9:16" ? ["instagram_reels", "youtube_shorts"] : ["youtube_long"];
          const checks = await Promise.all(targets.map((target) => preflight(final, target)));
          const errors = checks.flatMap((c) => c.errors);
          if (errors.length) {
            return {
              ok: false as const,
              reason: "stage_failed" as const,
              detail: `Preflight ${aspect}: ${errors.join(", ")}`,
            };
          }
          const info = checks[0]!.info;
          const report = await checkRender({
            file: final,
            plan,
            cutFile,
            aspect,
            maxFrozenSec: options.maxFrozenSec,
          });
          await saveArtifact(db, {
            videoId,
            kind: "craft_check",
            variant: `render:${aspect}`,
            createdBy: "editor",
            content: report,
            idempotencyKey: `footage:render-check:${planRow.id}:${aspect}`,
          });
          if (!report.passed) {
            const fails = report.findings.filter((f) => f.severity === "fail");
            return {
              ok: false as const,
              reason: "stage_failed" as const,
              detail: `The render broke ${fails.length} craft rule${fails.length === 1 ? "" : "s"}: ${fails.map((f) => `${f.rule} (${f.reason})`).join("; ")}`,
            };
          }

          const storageKey = `videos/${videoId}/footage/render-${planRow.id}/${aspect.replace(":", "x")}/video.mp4`;
          await store.putFile(storageKey, final, { contentType: "video/mp4" });
          const video = RenderedVideo.parse({
            ...info,
            storageKey,
            aspect,
            loudnessLufs: await measureLoudness(final),
            scenes: reel.scenes,
          });
          await saveArtifact(db, {
            videoId,
            kind: "sound_mix",
            variant: aspect,
            createdBy: "editor",
            content: {
              lufs: mix.lufs,
              truePeakDbtp: mix.truePeakDbtp,
              placed: mix.placed,
              dropped: mix.dropped,
            },
            idempotencyKey: `footage:sound-mix:${planRow.id}:${aspect}`,
          });
          await saveArtifact(db, {
            videoId,
            kind: "render",
            variant: aspect,
            createdBy: "editor",
            content: video,
            storageKey,
            meta: { plan: planRow.id },
            idempotencyKey: renderKey,
          });
          return { ok: true as const, video };
        });
        if (!outcome.ok) return outcome;
        files.push(outcome.video);
      }

      done("Rendered " + files.map((f) => f.aspect).join(" and "));
      return { ok: true, files };
    },

    async check({ videoId }) {
      const planRow = await getLatestArtifact(db, videoId, "edit_plan");
      if (!planRow) throw new Error("No edit plan for " + videoId);
      const plan = EditPlan.parse(planRow.content);
      const video = await getVideo(db, videoId);
      if (!video) throw new Error("Unknown video " + videoId);
      const brand = await getBrand(db, video.brandId);
      if (!brand) throw new Error("Unknown brand " + video.brandId);
      const problems: Problem[] = [];

      for (const aspect of plan.aspects) {
        const renderRow = await getLatestArtifact(db, videoId, "render", aspect);
        if (!renderRow) throw new Error(`No ${aspect} render for ${videoId}`);
        const render = RenderedVideo.parse(renderRow.content);
        const key = `footage:frame-check:${renderRow.id}`;
        let content = (await saved(videoId, key))?.content;
        if (!content) {
          await progress(videoId, "vision_check", "Checking every beat in " + aspect);
          try {
            content = await temporary(async (dir) => {
              const file = await local(render.storageKey, dir, "video.mp4");
              const times = beatFrameTimes(
                { cutaways: plan.cutaways, cutDurationMs: plan.cut.cutDurationMs },
                render.scenes,
              );
              const paths = await extractFrames(file, times, dir, checkFrameSize(rt.agents));
              const frames: SceneFrame[] = plan.beats.map((beat, i) => {
                const atMs = times[i]!.atMs;
                const cutaway = plan.cutaways.find((c) => c.startMs <= atMs && atMs < c.endMs);
                return {
                  sceneId: beat.id,
                  component: cutaway ? GRAPHIC_COMPONENT[cutaway.graphic] : "kinetic_captions",
                  text: plan.transcript.words
                    .slice(beat.words.first, beat.words.last + 1)
                    .map((w) => w.roman)
                    .join(" "),
                  path: paths[i]!.path,
                };
              });
              return checkFrames(rt.agents, {
                frames,
                aspect,
                scope: { brandId: brand.id, videoId },
                notes: await notesForRole("vision_check", brand.slug),
              });
            });
          } catch (error) {
            if (error instanceof OverBudgetError) {
              return { ok: false, reason: "budget_exceeded", ...failure(error) };
            }
            if (error instanceof AgentOutputError || error instanceof NoOfflineScriptError) {
              return { ok: false, reason: "stage_failed", ...failure(error) };
            }
            throw error;
          }
          await saveArtifact(db, {
            videoId,
            kind: "frame_check",
            variant: aspect,
            createdBy: "vision_check",
            content,
            idempotencyKey: key,
          });
        }
        for (const scene of FrameCheck.parse(content).scenes) {
          if (!scene.ok || scene.issues.length) {
            problems.push({
              ...scene,
              issues: scene.issues.map((issue) => ({
                ...issue,
                detail: aspect + " " + issue.detail,
              })),
            });
          }
        }
      }

      done(problems.length ? "Frame check found problems" : "Frame check passed");
      return { ok: true, problems };
    },

    async replan({ videoId, detail }) {
      const { prefix } = await attempt(videoId);
      const planRow = await getLatestArtifact(db, videoId, "edit_plan");
      if (!planRow) throw new Error("No edit plan for " + videoId);
      await event(
        videoId,
        { type: "visual_check_failed" },
        `${prefix}repair:${planRow.id}`,
        "vision_check",
        detail,
      );
    },

    async complete({ videoId }) {
      const { prefix } = await attempt(videoId);
      const planRow = await getLatestArtifact(db, videoId, "edit_plan");
      if (!planRow) throw new Error("No edit plan for " + videoId);
      await event(
        videoId,
        { type: "render_completed" },
        `${prefix}complete:${planRow.id}`,
        "editor",
      );
      await progress(videoId, "rendered", "Render, sound and checks complete");
    },

    async hold({ videoId, reason, detail, stack, service }) {
      const { prefix } = await attempt(videoId);
      const action = { type: "escalated" as const, reason, stack, service };
      await event(videoId, action, prefix + "hold", "footage", detail);
      await progress(videoId, "needs_human", detail);
    },
  };
}
