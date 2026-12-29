import { failure } from "../pipeline/failure";
import { join } from "node:path";
import {
  dataBlock,
  operatorNote,
  AgentOutputError,
  OverBudgetError,
  NoOfflineScriptError,
  writeScript,
  planScenes,
  checkFrames,
  notesForRole,
} from "@studio/agents";
import {
  Script,
  ScenePlan,
  StyleSpec,
  DesignTokens,
  RenderedVideo,
  RenderInput,
  RENDER_FPS,
  timeScenes,
  VoiceTrack,
  FrameCheck,
  FormatBrief,
  detectSensitive,
  type AspectRatio,
  type VideoId,
  type VideoEvent,
} from "@studio/core";
import {
  getVideo,
  getBrand,
  listBrandStyles,
  listStyles,
  listCandidates,
  getLatestArtifact,
  applyVideoEvent,
  saveArtifact,
  setVideoProgress,
  getVideoProgress,
  type Style,
} from "@studio/db";
import { buildVoiceTrack, FakeVoice, SayVoice, ElevenLabsVoice, KokoroVoice } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import { renderProduction, type Delivery } from "@studio/render/driver";
import { tokensForStyle } from "@studio/render/tokens";
import type { Runtime } from "../runtime";
import { sceneTextMetrics } from "@studio/render/text-metrics";
import { createFilmActivities, type FilmOptions } from "./film";
import type { Asked, ProductionActivities, Outcome, Problem } from "./types";

export interface ProductionOptions {
  repair?: { eventId: number; from: "approved" | "scripted" | "planned"; detail: string };
  driver?: typeof renderProduction;
  cacheDir?: string;
  onStage?: (line: string) => void;
  film?: FilmOptions;
}

// An operator prompt has no research item. Use the style outline and label
// the prompt explicitly so the writer knows to research its own sources.
function outline(style: Style): FormatBrief {
  const { beats, lengthSec, titlePattern } = style.spec;
  return {
    hook: beats[0]!.purpose,
    beats,
    lengthSec: lengthSec.min + 5,
    titlePattern,
    thumbnailPattern: "Feature the main subject",
    whyItWorks: style.description,
    gap: "Verify the operator's topic against primary sources",
    styleSlug: style.slug,
  };
}

/** Bind JSON activities to the runtime, keeping files, agents and SQL out of orchestration. */
export function createProductionActivities(
  rt: Runtime,
  options: ProductionOptions = {},
): ProductionActivities {
  const { db, store, agents, clock } = rt;
  // Review repairs need fresh keys even at revision zero. Frame repairs
  // remain inside that attempt, including after a worker restart.
  const repair = options.repair;
  const prefix = repair ? `production:repair-${repair.eventId}:` : "production:";
  const reuseScript = repair && repair.from !== "approved";
  const reusePlan = repair?.from === "planned";
  async function asked(videoId: VideoId): Promise<Asked | undefined> {
    if (!repair) return undefined;
    // Whatever was asked before the video was last made is answered. An operator release may
    // resume a send-back, or an earlier release, after an intervening hold.
    const { rows } = await db.query<{ id: number; type: string; detail: string }>(
      `SELECT id, event->>'type' AS type, coalesce(detail,'') AS detail FROM video_events
        WHERE video_id=$1 AND id<=$2 AND event->>'type' IN ('review_sent_back','human_released')
          AND to_state IN ('approved','scripted','planned')
          AND id > (SELECT coalesce(max(id),0) FROM video_events
                     WHERE video_id=$1 AND id<$2 AND event->>'type'='render_completed')
        ORDER BY id`,
      [videoId, repair.eventId],
    );
    const sentBack = rows.findLast((r) => r.type === "review_sent_back");
    // The operator's own latest note adds to what the review said.
    const notes = rows.filter((r) => r.type === "human_released" && r.detail);
    const note = notes.at(-1)?.detail ?? "";
    // The same note given again asks for nothing new, so it counts from when it was first given.
    const since = notes.slice(notes.findLastIndex((r) => r.detail !== note) + 1)[0];
    return {
      attempt: Number((since ?? sentBack)?.id ?? repair.eventId),
      sentBack: !!sentBack,
      review: sentBack?.detail ?? "",
      note,
      detail: [sentBack?.detail, note].filter(Boolean).join("\n"),
    };
  }
  const feedback = async (videoId: VideoId) => (await asked(videoId))?.detail ?? "";
  function producer(ask: Asked | undefined): Runtime["agents"] {
    if (!ask?.detail) return agents;
    const { review, note } = ask;
    const added = [
      ...(review ? [dataBlock("review feedback", review)] : []),
      ...operatorNote(note),
    ];
    return {
      mode: agents.mode,
      run: (request) => agents.run({ ...request, prompt: [request.prompt, ...added].join("\n\n") }),
    };
  }
  const done = options.onStage ?? (() => {});
  async function context(videoId: VideoId) {
    const video = await getVideo(db, videoId);
    if (!video) throw new Error("Unknown video " + videoId);
    const brand = await getBrand(db, video.brandId);
    if (!brand) throw new Error("Unknown brand " + video.brandId);
    const styles = await listBrandStyles(db, brand.id);
    // A film's style is Studio's own, asked for by name and never adopted by the brand.
    const style = video.styleId
      ? (styles.find((s) => s.id === video.styleId) ??
        (await listStyles(db)).find((s) => s.id === video.styleId && s.spec.format === "film"))
      : (styles.find((s) => s.spec.format === "short") ?? styles[0]);
    if (!style) throw new Error("No matching style for " + brand.slug);
    return { video, brand, style, scope: { brandId: brand.id, videoId } };
  }
  // Read by the exact attempt key. Latest would replay a later revision's
  // verdict against an earlier plan after an interrupted repair loop.
  async function saved(videoId: VideoId, key: string) {
    if (reuseScript && key === "script") return getLatestArtifact(db, videoId, key);
    if (reusePlan && key === "plan:0") {
      // Recover the original plan even if this attempt already repaired some frames.
      const { rows } = await db.query<{ content: unknown; meta: Record<string, unknown> }>(
        `SELECT content,meta FROM artifacts WHERE video_id=$1 AND kind='scene_plan'
         AND coalesce(idempotency_key,'') NOT LIKE $2 ORDER BY version DESC LIMIT 1`,
        [videoId, prefix + "%"],
      );
      return rows[0];
    }
    const { rows } = await db.query<{ content: unknown; meta: Record<string, unknown> }>(
      "SELECT content, meta FROM artifacts WHERE video_id=$1 AND idempotency_key=$2",
      [videoId, prefix + key],
    );
    return rows[0];
  }
  async function progress(videoId: VideoId, stage: string, activity: string) {
    const previous = await getVideoProgress(db, videoId);
    if (previous?.stage !== stage || previous.activity !== activity)
      await setVideoProgress(db, { videoId, stage, activity, at: clock.now() });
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
      idempotencyKey: prefix + key,
      at: clock.now(),
    });
  }
  async function agent<T extends object>(work: () => Promise<T | Outcome<T>>): Promise<Outcome<T>> {
    try {
      return { ok: true, ...(await work()) };
    } catch (error) {
      if (error instanceof OverBudgetError)
        return { ok: false, reason: "budget_exceeded", ...failure(error) };
      if (error instanceof AgentOutputError || error instanceof NoOfflineScriptError)
        return { ok: false, reason: "stage_failed", ...failure(error) };
      throw error;
    }
  }
  function renderInput(
    { plan, spec, tokens }: Awaited<ReturnType<typeof planFor>>,
    voice: VoiceTrack,
    script: Script,
    aspect: AspectRatio,
  ) {
    return RenderInput.parse({
      aspect,
      tokens,
      language: script.language,
      captionStyle: spec.captionStyle,
      fps: RENDER_FPS,
      durationMs: voice.durationMs,
      lines: voice.lines,
      scenes: timeScenes(plan, voice),
    });
  }
  async function planFor(videoId: VideoId, revision: number) {
    const row = await saved(videoId, "plan:" + revision);
    return {
      plan: ScenePlan.parse(row?.content),
      spec: StyleSpec.parse(row?.meta.spec),
      tokens: DesignTokens.parse(row?.meta.tokens),
    };
  }
  const short: ProductionActivities = {
    async write({ videoId }) {
      if (reuseScript) return { ok: true };
      if (!(await saved(videoId, "script"))) {
        const { brand, video, style, scope } = await context(videoId);
        await progress(videoId, "writer", "Writing the script");
        const brief = await getLatestArtifact(db, videoId, "brief");
        const candidate = video.candidateId
          ? (await listCandidates(db, brand.id)).find((c) => c.candidateId === video.candidateId)
          : undefined;
        const ask = await asked(videoId);
        const result = await agent(async () => {
          const script = await writeScript(agents, {
            brand,
            style,
            scope,
            topic: video.topic,
            angle: video.angle ?? video.topic,
            brief: brief ? FormatBrief.parse(brief.content) : outline(style),
            lessons: ask?.review ? [ask.review] : [],
            operatorNote: ask?.note,
            lead: candidate
              ? { url: candidate.item.url, title: candidate.item.title }
              : {
                  url: "https://operator.invalid/topics/" + videoId,
                  // The offline writer treats figures in a lead title as sourced.
                  title: "Operator prompt (unverified)",
                },
            notes: await notesForRole("writer", brand.slug),
          });
          await saveArtifact(db, {
            videoId,
            kind: "script",
            createdBy: "writer",
            content: script,
            idempotencyKey: prefix + "script",
          });
          return {};
        });
        if (!result.ok) return result;
      }
      await event(videoId, { type: "script_written" }, "written", "writer");
      done("Script written");
      return { ok: true };
    },
    async plan({ videoId, revision, problems }) {
      if (reusePlan && revision === 0) return { ok: true };
      const key = "plan:" + revision;
      if (!(await saved(videoId, key))) {
        await progress(videoId, "scene_planner", revision ? "Repairing scenes" : "Planning scenes");
        const { brand, style, scope } = await context(videoId);
        const ask = await asked(videoId);
        const result = await agent(async () => {
          const script = Script.parse((await saved(videoId, "script"))?.content);
          const plan = await planScenes(agents, {
            brand,
            scope,
            style,
            script,
            problems: [...(ask?.review ? [ask.review] : []), ...problems],
            operatorNote: ask?.note,
            notes: await notesForRole("scene_planner", brand.slug),
          });
          await saveArtifact(db, {
            videoId,
            kind: "scene_plan",
            createdBy: "scene_planner",
            content: plan,
            meta: {
              styleId: style.id,
              spec: style.spec,
              tokens: tokensForStyle(brand.profile.designTokens, style.spec),
            },
            idempotencyKey: prefix + key,
          });
          return {};
        });
        if (!result.ok) return result;
      }
      await event(videoId, { type: "scenes_planned" }, key, "scene_planner");
      done("Scenes planned");
      return { ok: true };
    },
    async voice({ videoId }) {
      let track = (await saved(videoId, "voice"))?.content;
      if (!track) {
        await progress(videoId, "producer", "Voicing the script and timing captions");
        const { brand } = await context(videoId);
        const script = Script.parse((await saved(videoId, "script"))?.content);
        const provider = {
          fake: new FakeVoice(),
          say: new SayVoice(),
          elevenlabs: new ElevenLabsVoice(),
          kokoro: new KokoroVoice(),
        }[rt.config.voiceProvider];
        if (!provider)
          return {
            ok: false,
            reason: "stage_failed",
            detail: "Unknown voice provider " + rt.config.voiceProvider,
          };
        const { voice, pronunciation } = brand.profile;
        const voiceId =
          provider.name === "say" && voice.voiceId === "demo-en" ? "Samantha" : voice.voiceId;
        const audio = await buildVoiceTrack({
          script,
          provider,
          voiceId,
          pronunciation,
          store,
          audioKey: repair ? `videos/${videoId}/production/${repair.eventId}/voice.wav` : undefined,
        });
        await saveArtifact(db, {
          videoId,
          kind: "voice",
          createdBy: "producer",
          content: audio,
          storageKey: audio.audioKey,
          idempotencyKey: prefix + "voice",
        });
        track = audio;
      }
      await saveArtifact(db, {
        videoId,
        kind: "captions",
        createdBy: "producer",
        content: VoiceTrack.parse(track).lines.map(({ lineId, captions }) => ({
          lineId,
          captions,
        })),
        idempotencyKey: prefix + "captions",
      });
      done("Voice and captions ready");
      return { ok: true };
    },
    async render({ videoId, revision }) {
      const { plan, spec, tokens } = await planFor(videoId, revision);
      const voice = VoiceTrack.parse((await saved(videoId, "voice"))?.content);
      const script = Script.parse((await saved(videoId, "script"))?.content);
      const files: RenderedVideo[] = [];
      const inputs: RenderInput[] = [];
      for (const aspect of new Set(spec.aspects)) {
        const row = await saved(videoId, `render:${revision}:${aspect}`);
        if (row) files.push(RenderedVideo.parse(row.content));
        else inputs.push(renderInput({ plan, spec, tokens }, voice, script, aspect));
      }
      if (inputs.length) {
        const report = async (line: string) => {
          // One line per scene as it renders, for the operator watching the command.
          if (line.startsWith("Rendering ")) done(line);
          await progress(videoId, "producer", line);
        };
        await report("Preparing the music and render");
        const deliveries = await (options.driver ?? renderProduction)({
          inputs,
          store,
          audioKey: voice.audioKey,
          feedback: await feedback(videoId),
          prefix: `videos/${videoId}/production/${repair ? repair.eventId + "/" : ""}${revision}`,
          progress: report,
          cacheDir: options.cacheDir,
        });
        for (const { video, stills } of deliveries) {
          await saveArtifact(db, {
            videoId,
            kind: "render",
            variant: video.aspect,
            createdBy: "producer",
            content: video,
            storageKey: video.storageKey,
            meta: { stills },
            idempotencyKey: `${prefix}render:${revision}:${video.aspect}`,
          });
          files.push(video);
        }
      }
      done("Rendered " + files.map((f) => f.aspect).join(" and "));
      return { ok: true, files };
    },
    async check({ videoId, revision }) {
      const planned = await planFor(videoId, revision);
      const { plan, spec } = planned;
      const { brand, scope } = await context(videoId);
      const script = Script.parse((await saved(videoId, "script"))?.content);
      return agent(async () => {
        const problems: Problem[] = [];
        for (const aspect of new Set(spec.aspects)) {
          const key = `check:${revision}:${aspect}`;
          let content = (await saved(videoId, key))?.content;
          if (!content) {
            await progress(videoId, "vision_check", "Checking every scene in " + aspect);
            const render = await saved(videoId, `render:${revision}:${aspect}`);
            const stills = render?.meta.stills as Delivery["stills"];
            content = await temporary(async (dir) => {
              const frames = [];
              for (const [index, scene] of plan.scenes.entries()) {
                const still = stills.find((s) => s.sceneId === scene.id);
                if (!still) throw new Error("Missing still for " + scene.id);
                const path = join(dir, index + ".png");
                await store.getToFile(still.storageKey, path);
                frames.push({
                  path,
                  sceneId: scene.id,
                  component: scene.component,
                  text: script.lines
                    .filter((l) => scene.lineIds.includes(l.id))
                    .map((l) => l.text)
                    .join(" "),
                });
              }
              const voice = VoiceTrack.parse((await saved(videoId, "voice"))?.content);
              return checkFrames(producer(await asked(videoId)), {
                frames,
                aspect,
                text: await sceneTextMetrics(renderInput(planned, voice, script, aspect)),
                scope,
                notes: await notesForRole("vision_check", brand.slug),
              });
            });
            await saveArtifact(db, {
              videoId,
              kind: "frame_check",
              variant: aspect,
              createdBy: "vision_check",
              content,
              idempotencyKey: prefix + key,
            });
          }
          for (const scene of FrameCheck.parse(content).scenes)
            if (!scene.ok || scene.issues.length)
              problems.push({
                ...scene,
                issues: scene.issues.map((issue) => ({
                  ...issue,
                  detail: aspect + " " + issue.detail,
                })),
              });
        }
        done(problems.length ? "Frame check found problems" : "Frame check passed");
        return { problems };
      });
    },
    async replan({ videoId, revision, detail }) {
      await event(
        videoId,
        { type: "visual_check_failed" },
        "repair:" + revision,
        "vision_check",
        detail,
      );
    },
    async complete({ videoId, revision }) {
      await event(videoId, { type: "render_completed" }, "complete:" + revision, "producer");
      await progress(videoId, "rendered", "Render and frame check complete");
    },
    async hold({ videoId, reason, detail, stack, service }) {
      const action = { type: "escalated" as const, reason, stack, service };
      await event(videoId, action, "hold", "producer", detail);
      await progress(videoId, "needs_human", detail);
    },
  };
  const film = createFilmActivities(
    {
      rt,
      prefix,
      reuseScript: !!reuseScript,
      reusePlan,
      cacheDir: options.cacheDir,
      done,
      context,
      saved,
      asked,
      producer,
      progress,
      event,
      agent,
    },
    options.film,
  );
  async function stagesFor(videoId: VideoId): Promise<typeof film> {
    return (await context(videoId)).style.spec.format === "film" ? film : short;
  }
  /**
   * The operator released a sensitive_topic hold into writing. Approving an idea held for anything
   * else says nothing about its subject, and a video sent back since then needs a new yes.
   */
  async function sensitiveApproved(videoId: VideoId) {
    const { rows } = await db.query(
      `SELECT 1 FROM video_events r
        WHERE video_id=$1 AND to_state='approved' AND event->>'type'='human_released'
          AND id > (SELECT coalesce(max(id),0) FROM video_events
                     WHERE video_id=$1 AND to_state='approved' AND event->>'type'<>'human_released')
          AND (SELECT event->>'reason' FROM video_events
                WHERE video_id=$1 AND id<r.id ORDER BY id DESC LIMIT 1)='sensitive_topic'
        LIMIT 1`,
      [videoId],
    );
    return rows.length > 0;
  }
  return {
    ...short,
    async write(input) {
      const { video } = await context(input.videoId);
      const sensitive = video.sensitive || detectSensitive(video.topic, video.angle).length > 0;
      if (!reuseScript && sensitive && !(await sensitiveApproved(input.videoId)))
        return {
          ok: false,
          reason: "sensitive_topic",
          detail: "Sensitive topic requires operator review",
        };
      return (await stagesFor(input.videoId)).write(input);
    },
    plan: async (input) => (await stagesFor(input.videoId)).plan(input),
    render: async (input) => (await stagesFor(input.videoId)).render(input),
    check: async (input) => (await stagesFor(input.videoId)).check(input),
    complete: async (input) => (await stagesFor(input.videoId)).complete(input),
  };
}
