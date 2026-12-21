import {
  AgentOutputError,
  checkSceneText,
  checkFrames,
  ChapterDraft,
  notesForRole,
  outlineFilm,
  planChapter,
  unsupportedClaims,
  writeChapter,
} from "@studio/agents";
import {
  chapterTitle,
  DesignTokens,
  fallbackScene,
  FilmOutline,
  filmChapters,
  filmPlan,
  FormatBrief,
  FrameCheck,
  LookPackId,
  MAX_FALLBACK_SHARE,
  MAX_FILM_CHAPTERS,
  outlineChapters,
  PARTS,
  RenderedVideo,
  Scene,
  ScenePlan,
  Script,
  StyleSpec,
  validateFilm,
  validateQuotes,
  validateScenePlan,
  VoiceTrack,
  type AspectRatio,
  type Chapter,
  type VideoEvent,
  type VideoId,
} from "@studio/core";
import {
  getLatestArtifact,
  saveArtifact,
  type Brand,
  type NewArtifact,
  type Style,
  type Video,
} from "@studio/db";
import { temporary } from "@studio/media/ffmpeg";
import {
  chapterInputs,
  LOOK_PACKS,
  renderFilmProduction,
  retireScenes,
  type Delivery,
} from "@studio/render/driver";
import { sceneTextMetrics } from "@studio/render/text-metrics";
import { tokensForStyle } from "@studio/render/tokens";
import { join } from "node:path";
import { z } from "zod";
import type { Runtime } from "../runtime";
import type { Outcome, Problem, ProductionActivities } from "./types";

const FilmLength = z.strictObject({
  /** Numbered chapters. The outliner decides when absent. */
  chapters: z.int().positive().optional(),
  minutes: z.int().positive().optional(),
});
export interface FilmOptions extends z.infer<typeof FilmLength> {
  render?: typeof renderFilmProduction;
}

/** What a film's stages borrow from production: keyed artifacts, events, progress and failure handling. */
export interface Stage {
  rt: Runtime;
  prefix: string;
  reuseScript: boolean;
  reusePlan: boolean;
  cacheDir?: string;
  done: (line: string) => void;
  context: (videoId: VideoId) => Promise<{
    video: Video;
    brand: Brand;
    style: Style;
    scope: { brandId: Brand["id"]; videoId: VideoId };
  }>;
  saved: (
    videoId: VideoId,
    key: string,
  ) => Promise<{ content?: unknown; meta: Record<string, unknown> } | undefined>;
  /**
   * What is still asked of the video since it was last made: the review that sent it back and
   * the operator's latest note. `attempt` numbers the first attempt that could act on all of it.
   */
  asked: (
    videoId: VideoId,
  ) => Promise<{ attempt: number; sentBack: boolean; detail: string } | undefined>;
  /** The agents, told the review's feedback with every request. */
  producer: (feedback: string) => Runtime["agents"];
  progress: (videoId: VideoId, stage: string, activity: string) => Promise<void>;
  event: (videoId: VideoId, action: VideoEvent, key: string, actor: string) => Promise<void>;
  agent: <T extends object>(work: () => Promise<T | Outcome<T>>) => Promise<Outcome<T>>;
}

// A hundred ids per chapter, so a chapter's lines and scenes keep theirs when another one changes.
const numbered = (letter: "L" | "S", chapterId: string, i: number) =>
  letter + String((Number(chapterId.slice(1)) + 1) * 100 + i + 1);

const CLOSING: Record<Script["language"], string> = {
  en: "Every source behind this film is listed in the description.",
  hi: "इस फ़िल्म का हर स्रोत विवरण में दिया गया है।",
  hinglish: "Is film ka har source description mein diya gaya hai.",
};

/** The chapters' drafts as one script with film-wide line ids, opened by the hook and closed by the credits. */
export function joinChapters(
  outline: FilmOutline,
  drafts: readonly ChapterDraft[],
  { language, styleSlug, hook }: Pick<Script, "language" | "styleSlug"> & { hook: boolean },
): Script {
  const chapters = filmChapters(outline, hook);
  const written = new Map(outlineChapters(outline).map(({ id }, i) => [id, drafts[i]!.lines]));
  const sources = new Map<string, Script["sources"][number]>();
  for (const source of drafts.flatMap((d) => d.sources)) {
    const known = sources.get(source.url);
    sources.set(source.url, {
      ...source,
      ...known,
      passages: [...(known?.passages ?? []), ...(source.passages ?? [])],
    });
  }
  return Script.parse({
    language,
    styleSlug,
    workingTitle: outline.title,
    chapters,
    quotes: drafts.flatMap((d) => d.quotes),
    sources: [...sources.values()],
    lines: chapters.flatMap(({ id: chapterId, kind: beat }) => {
      const spoken = beat === "hook" ? outline.hook : CLOSING[language];
      return (written.get(chapterId) ?? [{ text: spoken, claims: [] }]).map((line, i) => ({
        ...line,
        id: numbered("L", chapterId, i),
        chapterId,
        beat,
      }));
    }),
  });
}

/** The chapters whose lines or scenes a review names, as "L304" is in C2. */
export function chaptersNamed(feedback: string): Set<string> {
  return new Set(
    Array.from(feedback.matchAll(/\b[LS](\d+)\d{2}\b/g), ([, n]) => "C" + (Number(n) - 1)),
  );
}

/** Which attempt saved an artifact, read from its key. */
const ATTEMPT = "coalesce(substring(idempotency_key from 'repair-([0-9]+):')::int, 0)";

/** The hook as a claim against everything the chapters saved. */
function hookClaim(
  { hook }: FilmOutline,
  drafts: readonly ChapterDraft[],
): Parameters<typeof unsupportedClaims>[1] {
  const [url, passageId] = ["https://film.invalid/hook", "C0-p1"];
  const text = drafts
    .flatMap((d) => d.sources.flatMap((s) => s.passages?.map((p) => p.text) ?? []))
    .join("\n");
  return {
    lines: [{ id: "L1", text: hook, claims: [{ text: hook, sourceUrl: url, passageId }] }],
    sources: [{ url, title: "Film", publisher: "Film", passages: [{ id: passageId, text }] }],
  };
}

/** The spoken opening and closing lines, as large type. */
function bookend(lines: Script["lines"], script: Script): Scene {
  return fallbackScene(
    {
      id: "S1",
      component: "kinetic_captions",
      props: {},
      lineIds: lines.map((l) => l.id),
      transition: "cut",
    },
    script,
  );
}

/** The stages a film does differently. Voice, events, holds and repair counting are production's own. */
export function createFilmActivities(
  stage: Stage,
  options: FilmOptions = {},
): Pick<ProductionActivities, "write" | "plan" | "render" | "check" | "complete"> {
  const { rt, prefix, saved, progress, agent, event, context, done } = stage;
  const { db, store, agents } = rt;
  const save = (videoId: VideoId, key: string, artifact: Omit<NewArtifact, "videoId">) =>
    saveArtifact(db, { ...artifact, videoId, idempotencyKey: prefix + key });
  const scriptOf = async (videoId: VideoId) =>
    Script.parse((await saved(videoId, "script"))?.content);
  const linesOf = (script: Script, chapter: Chapter) =>
    script.lines.filter((l) => l.chapterId === chapter.id);

  const feedback = async (videoId: VideoId) => (await stage.asked(videoId))?.detail ?? "";

  /** What earlier attempts made of each chapter that this one keeps. Nothing on a first attempt. */
  async function kept(
    videoId: VideoId,
    kind: "chapter_script" | "chapter_plan",
    ids: readonly string[],
    fits: (id: string, meta: Record<string, unknown>) => boolean = () => true,
  ): Promise<Map<string, unknown>> {
    const ask = await stage.asked(videoId);
    if (!ask) return new Map();
    // Rows of this attempt are left out, so a restart decides the same way again.
    const { rows } = await db.query<{
      id: string;
      content: unknown;
      meta: Record<string, unknown>;
      attempt: number;
    }>(
      `SELECT DISTINCT ON (variant) variant AS id, content, meta, ${ATTEMPT} AS attempt
         FROM artifacts WHERE video_id=$1 AND kind=$2 AND idempotency_key NOT LIKE $3
        ORDER BY variant, version DESC`,
      [videoId, kind, prefix + "%"],
    );
    const usable = rows.filter((r) => ids.includes(r.id) && fits(r.id, r.meta));
    const made = await lastWhole(videoId, kind);
    const named = chaptersNamed(ask.detail);
    // Chapters already in a finished or refused whole are not work in progress any more.
    const fresh = (r: { attempt: number }) => r.attempt > made;
    const answers = (r: { attempt: number }) => fresh(r) && r.attempt >= ask.attempt;
    // A request that names no chapter is about all of them, once the film has been whole.
    const everyOne = ask.sentBack || (!!ask.detail && made >= 0);
    let keep = usable.filter((r) =>
      named.size ? !named.has(r.id) || answers(r) : everyOne ? answers(r) : fresh(r),
    );
    // On a first draft it guides the chapters still to write, or all of them if none are.
    if (!named.size && ask.detail && keep.length === ids.length) keep = keep.filter(answers);
    return new Map(keep.map((r) => [r.id, r.content]));
  }

  /** The last earlier attempt that joined its chapters into a whole, accepted or refused, or -1. */
  async function lastWhole(videoId: VideoId, kind: "chapter_script" | "chapter_plan") {
    const wholes =
      kind === "chapter_script" ? ["script", "script_refused"] : ["scene_plan", "plan_refused"];
    const { rows } = await db.query<{ attempt: number | null }>(
      `SELECT max(${ATTEMPT}) AS attempt FROM artifacts
        WHERE video_id=$1 AND kind = ANY($2::text[]) AND idempotency_key NOT LIKE $3`,
      [videoId, wholes, prefix + "%"],
    );
    return rows[0]!.attempt ?? -1;
  }

  /** Whether this attempt may keep the spoken opening. Nobody rewrites it, so a refused one goes for good. */
  async function hookAllowed(videoId: VideoId): Promise<boolean> {
    if (chaptersNamed(await feedback(videoId)).has("C0")) return false;
    const before = await getLatestArtifact(db, videoId, "script");
    return !before || Script.parse(before.content).chapters?.[0]?.kind === "hook";
  }

  /** The length the operator asked for, kept with the video for any process that continues it. */
  async function targetOf(videoId: VideoId) {
    const { chapters, minutes } = options;
    if (chapters === undefined && minutes === undefined)
      return FilmLength.parse((await getLatestArtifact(db, videoId, "film_target"))?.content ?? {});
    await saveArtifact(db, {
      videoId,
      kind: "film_target",
      createdBy: "operator",
      content: { chapters, minutes },
      idempotencyKey: `film-target:${chapters}:${minutes}`,
    });
    return { chapters, minutes };
  }

  async function outlineOf(videoId: VideoId): Promise<FilmOutline> {
    // Every later attempt keeps the film's chapters and changes what they say or show.
    const row =
      (await saved(videoId, "outline")) ??
      ((await stage.asked(videoId))
        ? await getLatestArtifact(db, videoId, "film_outline")
        : undefined);
    if (row) return FilmOutline.parse(row.content);
    const target = await targetOf(videoId);
    await progress(videoId, "film_outliner", "Outlining the chapters");
    const { brand, video, style, scope } = await context(videoId);
    const brief = await getLatestArtifact(db, videoId, "brief");
    const { lengthSec, lookPacks } = style.spec;
    const seconds = target.minutes ? target.minutes * 60 : undefined;
    const outline = await outlineFilm(agents, {
      brand,
      // The film may have as many chapters as the outline settles on.
      scope: { ...scope, chapters: (target.chapters ?? MAX_FILM_CHAPTERS) + 1 },
      topic: video.topic,
      angle: video.angle ?? video.topic,
      brief: brief ? FormatBrief.parse(brief.content) : undefined,
      target: {
        chapters: target.chapters,
        seconds: seconds ? { min: seconds * 0.8, max: seconds * 1.15 } : lengthSec,
        lookPacks: lookPacks ?? LookPackId.options,
      },
      lessons: [],
      notes: await notesForRole("film_outliner", brand.slug),
    });
    await save(videoId, "outline", {
      kind: "film_outline",
      createdBy: "film_outliner",
      content: outline,
    });
    done(`Outlined ${outline.chapters.length} chapters: ${outline.title}`);
    return outline;
  }

  /** Where a film's calls are charged: a video's budget for each chapter, and one for the outline. */
  async function chargeTo(videoId: VideoId) {
    const [{ scope }, outline] = await Promise.all([context(videoId), outlineOf(videoId)]);
    return { ...scope, chapters: outline.chapters.length + 1 };
  }

  /** The renderer's inputs for one revision, on the voice's clock. */
  async function filmOf(videoId: VideoId, revision: number) {
    const row = await saved(videoId, "plan:" + revision);
    const plan = ScenePlan.parse(row?.content);
    const spec = StyleSpec.parse(row?.meta.spec);
    const tokens = DesignTokens.parse(row?.meta.tokens);
    const script = await scriptOf(videoId);
    const voice = VoiceTrack.parse((await saved(videoId, "voice"))?.content);
    const film = filmPlan(script, plan, voice, LOOK_PACKS);
    const fallback = new Set(row?.meta.fallback as string[] | undefined);
    return { plan, spec, tokens, script, voice, film, fallback };
  }

  /** Scenes the finished voice leaves too short, too long or too still, among those a planner can redraw. */
  function mistimed({ plan, script, spec, film, fallback }: Awaited<ReturnType<typeof filmOf>>) {
    const drawn = film.chapters
      .filter(({ chapter }) => chapter.kind !== "hook" && chapter.kind !== "credits")
      .flatMap((c) => c.scenes)
      .filter((s) => s.component !== "chapter_title" && !fallback.has(s.id));
    const untimed = new Set(validateScenePlan(plan, script, spec).map((p) => JSON.stringify(p)));
    return validateScenePlan(plan, script, spec, drawn)
      .filter((p) => !untimed.has(JSON.stringify(p)))
      .flatMap(({ sceneId, problem }) => {
        const scene = drawn.find((s) => s.id === sceneId);
        if (!scene) return [];
        // The planner only had an estimate, so tell it how long the voice really takes.
        const seconds = ((scene.endMs - scene.startMs) / 1000).toFixed(1);
        return [{ sceneId: scene.id, problem: `${problem}. The voice takes ${seconds} s here` }];
      });
  }

  async function savePlan(
    videoId: VideoId,
    revision: number,
    { spec, tokens }: { spec: unknown; tokens: unknown },
    scenes: readonly Scene[],
    fallback: readonly string[],
  ) {
    const { styleSlug } = await scriptOf(videoId);
    await save(videoId, "plan:" + revision, {
      kind: "scene_plan",
      createdBy: "scene_planner",
      content: ScenePlan.parse({ styleSlug, scenes }),
      meta: { spec, tokens, fallback },
    });
  }

  async function firstPlan(videoId: VideoId) {
    const { brand, style } = await context(videoId);
    const scope = await chargeTo(videoId);
    const script = await scriptOf(videoId);
    const { ruler } = await outlineOf(videoId);
    const notes = await notesForRole("scene_planner", brand.slug);
    const planner = stage.producer(await feedback(videoId));
    const scenes: Scene[] = [];
    const chapters = script.chapters!;
    // A plan holds only for the very lines it was drawn from.
    const said = new Map(chapters.map((c) => [c.id, JSON.stringify(linesOf(script, c))]));
    const drawnBefore = await kept(
      videoId,
      "chapter_plan",
      chapters.map((c) => c.id),
      (id, meta) => meta.said === said.get(id),
    );
    for (const chapter of chapters) {
      const key = "chapter-plan:" + chapter.id;
      let content = (await saved(videoId, key))?.content ?? drawnBefore.get(chapter.id);
      if (!content) {
        await progress(videoId, "scene_planner", "Planning " + chapter.title);
        const lines = linesOf(script, chapter);
        const titled = chapter.kind === "chapter";
        const drawn =
          chapter.kind === "hook" || chapter.kind === "credits"
            ? [bookend(lines, script)]
            : await planChapter(planner, {
                brand,
                scope,
                notes,
                script,
                chapter,
                lines: titled ? lines.slice(1) : lines,
                components: style.spec.components,
              });
        const card = titled && {
          component: "chapter_title" as const,
          props: chapterTitle(chapter, ruler),
          lineIds: [lines[0]!.id],
          transition: "fade" as const,
        };
        content = [...(card ? [card] : []), ...drawn].map((scene, i) =>
          Scene.parse({ ...scene, id: numbered("S", chapter.id, i) }),
        );
        await save(videoId, key, {
          kind: "chapter_plan",
          variant: chapter.id,
          createdBy: "scene_planner",
          content,
          meta: { said: said.get(chapter.id) },
        });
        done("Planned " + chapter.title);
      }
      scenes.push(...Scene.array().parse(content));
    }
    const plan = ScenePlan.parse({ styleSlug: script.styleSlug, scenes });
    const problems = [
      ...validateFilm(script, ruler, plan),
      ...validateScenePlan(plan, script, style.spec),
    ].map(({ sceneId, problem }) => [sceneId, problem].filter(Boolean).join(" "));
    if (problems.length) {
      await save(videoId, "plan-refused", {
        kind: "plan_refused",
        createdBy: "scene_planner",
        content: { problems },
      });
      return problems;
    }
    await savePlan(
      videoId,
      0,
      { spec: style.spec, tokens: tokensForStyle(brand.profile.designTokens, style.spec) },
      scenes,
      [],
    );
    return [];
  }

  /** Redraw only the scenes that failed. The second time, say the line in plain type instead. */
  async function repair(videoId: VideoId, revision: number, problems: readonly Problem[]) {
    const { brand, style } = await context(videoId);
    const scope = await chargeTo(videoId);
    const script = await scriptOf(videoId);
    const before = await saved(videoId, "plan:" + (revision - 1));
    const { scenes } = ScenePlan.parse(before?.content);
    const fallback = new Set(before?.meta.fallback as string[] | undefined);
    const planner = stage.producer(await feedback(videoId));
    for (const { sceneId, issues } of problems) {
      const at = scenes.findIndex((s) => s.id === sceneId);
      const scene = scenes[at];
      // Code draws the title card from the checked outline, so there is nothing to replan.
      if (!scene || scene.component === "chapter_title") continue;
      const lines = script.lines.filter((l) => scene.lineIds.includes(l.id));
      const chapter = script.chapters!.find((c) => c.id === lines[0]!.chapterId)!;
      await progress(videoId, "scene_planner", `Redrawing ${sceneId} in ${chapter.title}`);
      let next: Scene | undefined;
      if (revision < 2) {
        const others = scenes.filter((s) =>
          linesOf(script, chapter).some((l) => l.id === s.lineIds[0]),
        );
        // The rest of the chapter has used up some parts, and its neighbours rule out repeats.
        const free = style.spec.components.filter(
          (id) =>
            others.filter((s) => s.component === id).length < PARTS[id].maxPerChapter &&
            id !== scenes[at - 1]?.component &&
            id !== scenes[at + 1]?.component,
        );
        [next] = await planChapter(planner, {
          brand,
          scope,
          script,
          chapter,
          lines,
          components: free,
          repair: { scene, problems: issues.map((i) => i.detail) },
        }).catch((error: unknown) => {
          // No valid redraw becomes plain type. An outage or a spent budget still stops the film.
          if (error instanceof AgentOutputError) return [];
          throw error;
        });
      }
      if (next) scenes[at] = { ...next, id: scene.id, transition: scene.transition };
      else {
        scenes[at] = fallbackScene(scene, script);
        fallback.add(scene.id);
      }
    }
    if (fallback.size > scenes.length * MAX_FALLBACK_SHARE)
      return `${fallback.size} of ${scenes.length} scenes could not be drawn: ${[...fallback].join(", ")}`;
    const { spec, tokens } = before!.meta;
    await savePlan(videoId, revision, { spec, tokens }, scenes, [...fallback]);
    return undefined;
  }

  return {
    async write({ videoId }) {
      if (stage.reuseScript) return { ok: true };
      const result = await agent(async () => {
        if (await saved(videoId, "script")) return {};
        const { brand, style } = await context(videoId);
        const scope = await chargeTo(videoId);
        const outline = await outlineOf(videoId);
        const chapters = outlineChapters(outline);
        const notes = await notesForRole("writer", brand.slug);
        const drafts: ChapterDraft[] = [];
        const writer = stage.producer(await feedback(videoId));
        const writtenBefore = await kept(
          videoId,
          "chapter_script",
          chapters.map((c) => c.id),
        );
        for (const [index, chapter] of chapters.entries()) {
          const key = "chapter:" + chapter.id;
          const written = (await saved(videoId, key))?.content ?? writtenBefore.get(chapter.id);
          if (written) {
            drafts.push(ChapterDraft.parse(written));
            continue;
          }
          const previous =
            drafts
              .at(-1)
              ?.lines.slice(-2)
              .map((l) => l.text) ?? [];
          let problems: string[] = [];
          let draft: ChapterDraft | undefined;
          for (let attempt = 0; attempt < 2; attempt++) {
            await progress(videoId, "writer", "Writing " + chapter.title);
            draft = await writeChapter(writer, {
              brand,
              outline,
              chapter,
              index,
              previous,
              problems,
              scope,
              notes,
            });
            await progress(videoId, "claim_checker", "Checking the claims in " + chapter.title);
            problems = await unsupportedClaims(agents, draft, scope);
            if (!problems.length) break;
          }
          if (problems.length)
            return {
              ok: false,
              reason: "stage_failed",
              detail: `${chapter.title} still has unsupported claims. ${problems.join(" ")}`,
            };
          await save(videoId, key, {
            kind: "chapter_script",
            variant: chapter.id,
            createdBy: "writer",
            content: draft,
          });
          drafts.push(draft!);
          done("Wrote " + chapter.title);
        }
        // The hook promises something, so the film's own passages must bear it out or it goes.
        const allowed = await hookAllowed(videoId);
        if (!allowed) done("Dropped the hook: it was sent back");
        const hook =
          allowed && !(await unsupportedClaims(agents, hookClaim(outline, drafts), scope)).length;
        if (allowed && !hook) done("Dropped the hook: no passage supports it");
        const script = joinChapters(outline, drafts, {
          hook,
          language: brand.language,
          styleSlug: style.slug,
        });
        const problems = [
          ...validateFilm(script, outline.ruler).map((p) => p.problem),
          ...validateQuotes(script),
        ];
        if (problems.length) {
          await save(videoId, "script-refused", {
            kind: "script_refused",
            createdBy: "writer",
            content: { problems },
          });
          return { ok: false, reason: "stage_failed", detail: problems.join(" ") };
        }
        await save(videoId, "script", { kind: "script", createdBy: "writer", content: script });
        return {};
      });
      if (!result.ok) return result;
      await event(videoId, { type: "script_written" }, "written", "writer");
      done("Script written");
      return { ok: true };
    },

    async plan({ videoId, revision, problems }) {
      if (stage.reusePlan && revision === 0) return { ok: true };
      const key = "plan:" + revision;
      const result = await agent(async () => {
        if (await saved(videoId, key)) return {};
        const failed = revision
          ? await repair(videoId, revision, problems)
          : (await firstPlan(videoId)).join(". ");
        return failed ? { ok: false, reason: "stage_failed", detail: failed } : {};
      });
      if (!result.ok) return result;
      await event(videoId, { type: "scenes_planned" }, key, "scene_planner");
      done("Scenes planned");
      return { ok: true };
    },

    async render({ videoId, revision }) {
      const { film, voice, tokens, script, spec } = await filmOf(videoId, revision);
      const files: RenderedVideo[] = [];
      for (const aspect of new Set(spec.aspects)) {
        const key = `render:${revision}:${aspect}`;
        const row = await saved(videoId, key);
        if (row) {
          files.push(RenderedVideo.parse(row.content));
          continue;
        }
        await progress(videoId, "producer", "Rendering the chapters in " + aspect);
        const { video, stills } = await (options.render ?? renderFilmProduction)({
          videoId,
          film,
          voice,
          brand: tokens,
          language: script.language,
          aspect,
          store,
          prefix: `videos/${videoId}/production/${prefix.replace(/\W+/g, "-")}${revision}`,
          cacheDir: stage.cacheDir,
          progress: done,
        });
        await save(videoId, key, {
          kind: "render",
          variant: aspect,
          createdBy: "producer",
          content: video,
          storageKey: video.storageKey,
          meta: { stills },
        });
        files.push(video);
      }
      done("Rendered " + files.map((f) => f.aspect).join(" and "));
      return { ok: true, files };
    },

    async check({ videoId, revision }) {
      const made = await filmOf(videoId, revision);
      const { film, voice, tokens, script, spec, plan } = made;
      const { brand } = await context(videoId);
      const scope = await chargeTo(videoId);
      return agent(async () => {
        const problems: Problem[] = [];
        for (const aspect of new Set(spec.aspects)) {
          const key = `check:${revision}:${aspect}`;
          let content = (await saved(videoId, key))?.content;
          if (!content) {
            await progress(videoId, "vision_check", "Checking every scene in " + aspect);
            const inputs = chapterInputs(film, voice, tokens, script.language, aspect);
            const metrics = (await Promise.all(inputs.map((i) => sceneTextMetrics(i)))).flat();
            const measured = new Set(metrics.filter((m) => m.blocks.length).map((m) => m.sceneId));
            // Code reads every scene's text. The eye is for scenes without any, and one per chapter.
            const sampled = new Set(
              film.chapters.flatMap((c) => c.scenes[Math.floor(c.scenes.length / 2)]?.id ?? []),
            );
            const wanted = await feedback(videoId);
            const looked = plan.scenes.filter(
              (s) =>
                sampled.has(s.id) ||
                !measured.has(s.id) ||
                [s.id, ...s.lineIds].some((id) => wanted.includes(id)),
            );
            const seen = await look(videoId, revision, aspect, looked, script, {
              scope,
              notes: await notesForRole("vision_check", brand.slug),
            });
            content = FrameCheck.parse({
              aspect,
              scenes: plan.scenes.map(({ id }) => {
                const text = metrics.find((m) => m.sceneId === id);
                const issues = [
                  ...(seen.scenes.find((s) => s.sceneId === id)?.issues ?? []),
                  ...(text ? checkSceneText(text) : []),
                ];
                return { sceneId: id, ok: !issues.length, issues };
              }),
            });
            await save(videoId, key, {
              kind: "frame_check",
              variant: aspect,
              createdBy: "vision_check",
              content,
              meta: { looked: looked.length },
            });
          }
          problems.push(...FrameCheck.parse(content).scenes.filter((s) => !s.ok));
        }
        for (const { sceneId, problem } of mistimed(made)) {
          const issue = { kind: "mistimed" as const, detail: problem };
          const known = problems.find((p) => p.sceneId === sceneId);
          if (known) known.issues.push(issue);
          else problems.push({ sceneId, ok: false, issues: [issue] });
        }
        done(problems.length ? "Frame check found problems" : "Frame check passed");
        return { problems };
      });
    },

    async complete({ videoId, revision }) {
      await event(videoId, { type: "render_completed" }, "complete:" + revision, "producer");
      await progress(videoId, "rendered", "Render and frame check complete");
      await retireScenes(videoId, stage.cacheDir);
    },
  };

  async function look(
    videoId: VideoId,
    revision: number,
    aspect: AspectRatio,
    scenes: readonly Scene[],
    script: Script,
    options: Pick<Parameters<typeof checkFrames>[1], "scope" | "notes">,
  ) {
    const render = await saved(videoId, `render:${revision}:${aspect}`);
    const stills = render?.meta.stills as Delivery["stills"];
    return temporary(async (dir) => {
      const frames = [];
      for (const scene of scenes) {
        const still = stills.find((s) => s.sceneId === scene.id);
        if (!still) throw new Error("Missing still for " + scene.id);
        const path = join(dir, scene.id + ".png");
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
      return checkFrames(stage.producer(await feedback(videoId)), { ...options, frames, aspect });
    });
  }
}
