import { z } from "zod";
import {
  CaptionToken,
  ComponentId,
  EditPlan,
  RenderedVideo,
  Script,
  SourceClip,
  type BrandId,
  type VideoId,
} from "@studio/core";
import {
  getLatestArtifact,
  getVideo,
  getVideoOrigin,
  type Artifact,
  type Queryable,
} from "@studio/db";
import { cutawayText } from "@studio/render/reel";

const order = z.object({ scenes: z.array(z.object({ component: ComponentId })).min(1) });
const drawn = z.object({ scenes: z.array(z.object({ props: z.record(z.string(), z.unknown()) })) });

/** Every string in a scene's props, which is what the scene draws besides the captions. */
function screenText(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(screenText);
  if (value && typeof value === "object") return Object.values(value).flatMap(screenText);
  return [];
}
const line = z.object({ captions: z.array(CaptionToken).min(1) });
const lines = z.array(line).min(1);
const captionData = z.union([
  lines,
  z.object({ lines }).transform((value) => value.lines),
  z
    .array(CaptionToken)
    .min(1)
    .transform((captions) => [{ captions }]),
]);

/** Shorts are vertical first. A film has only its wide cut. */
function validateRenders(portrait: Artifact | undefined, landscape: Artifact | undefined) {
  const youtube = landscape ?? portrait;
  if (!youtube) return;
  const ref = (a: Artifact, aspect: RenderedVideo["aspect"]) => ({
    aspect,
    id: a.id,
    version: a.version,
  });
  const renders = {
    ...(portrait ? { instagram: ref(portrait, "9:16") } : {}),
    youtube: landscape ? ref(landscape, "16:9") : ref(youtube, "9:16"),
  };
  const media = [portrait, landscape].flatMap((a) => {
    if (!a) return [];
    const render = RenderedVideo.parse(a.content);
    if (
      !render.scenes.length ||
      render.scenes.some(
        (s) =>
          s.startMs < 0 ||
          s.endMs <= s.startMs ||
          s.startMs >= render.durationMs ||
          s.endMs > render.durationMs + 250,
      ) ||
      render.aspect !== a.variant ||
      (a.storageKey && render.storageKey !== a.storageKey)
    )
      throw new z.ZodError([]);
    return render;
  });
  return { media, renders };
}

/** Project production artifacts into separate machine evidence and viewer captions. */
export async function production(db: Queryable, id: VideoId) {
  const script = await getLatestArtifact(db, id, "script");
  const plan = await getLatestArtifact(db, id, "scene_plan");
  const captions =
    (await getLatestArtifact(db, id, "captions")) ?? (await getLatestArtifact(db, id, "voice"));
  const portrait = await getLatestArtifact(db, id, "render", "9:16");
  const landscape = await getLatestArtifact(db, id, "render", "16:9");
  if (!script || !plan || !captions) return;
  const written = Script.parse(script.content);
  const valid = validateRenders(portrait, landscape);
  // Only a film may go without its vertical cut. A short missing one is unfinished.
  if (!valid || (!portrait && !written.chapters)) return;
  const { media, renders } = valid;
  const styleVersion = (portrait ?? landscape)?.meta.styleVersion;
  return {
    script: written,
    media,
    renders,
    styleVersion: typeof styleVersion === "string" ? styleVersion : written.styleSlug,
    signature: [script.id, plan.id, captions.id, portrait?.id, landscape?.id].join("/"),
    order: order.parse(plan.content).scenes.map((s) => s.component),
    onScreen: drawn
      .parse(plan.content)
      .scenes.map((s) => screenText(s.props).join(" · "))
      .filter(Boolean),
    captions: captionData
      .parse(captions.content)
      .map((l) => l.captions.map((c) => c.text).join(" ")),
  };
}

/** A filmed video's evidence: the transcript stands in for the script. */
export async function footageProduction(db: Queryable, id: VideoId) {
  const clip = await getLatestArtifact(db, id, "source_clip");
  const planRow = await getLatestArtifact(db, id, "edit_plan");
  const portrait = await getLatestArtifact(db, id, "render", "9:16");
  const landscape = await getLatestArtifact(db, id, "render", "16:9");
  const video = await getVideo(db, id);
  if (!clip || !planRow || !portrait || !video) return;
  const valid = validateRenders(portrait, landscape);
  if (!valid) return;
  const { media, renders } = valid;
  const plan = EditPlan.parse(planRow.content);
  const spanWords = (first: number, last: number) =>
    plan.transcript.words
      .slice(first, last + 1)
      .map((w) => w.roman)
      .join(" ");
  const titleStrip = plan.hook.title
    ? [spanWords(plan.hook.title.first, plan.hook.title.last)]
    : [];
  const cutawayTexts = plan.cutaways.map((c) => {
    const beat = plan.beats.find((b) => b.id === c.beat);
    return beat ? cutawayText(beat, plan.transcript.words, c.graphic).join(" · ") : "";
  });
  return {
    origin: "footage" as const,
    media,
    renders,
    plan,
    narration: {
      language: plan.transcript.language,
      workingTitle: video.topic.slice(0, 100),
      styleSlug: "footage-" + plan.look.id,
      lines: plan.beats.map((b) => ({ text: spanWords(b.words.first, b.words.last) })),
      sources: [] as { title: string }[],
    },
    transcript: plan.transcript.words.map((w) => w.roman).join(" "),
    declaration: SourceClip.parse(clip.content).declaration,
    styleVersion: "footage-" + plan.look.id,
    signature: [clip.id, planRow.id, portrait.id, landscape?.id].join("/"),
    order: plan.beats.map((b) => b.kinds[0]!),
    captions:
      plan.captions.mode === "typography"
        ? plan.beats.map((b) => spanWords(b.words.first, b.words.last))
        : plan.captions.groups.map((g) => spanWords(g.words.first, g.words.last)),
    onScreen: [...titleStrip, ...cutawayTexts].filter(Boolean),
  };
}

/** The evidence for packaging and review, by the video's origin. */
export async function evidence(db: Queryable, id: VideoId) {
  if ((await getVideoOrigin(db, id)) === "footage") return footageProduction(db, id);
  const data = await production(db, id);
  return data ? { origin: "generated" as const, ...data } : undefined;
}

/** One latest scene order for each of the ten most recently published videos. */
export async function lastOrders(db: Queryable, brandId: BrandId, videoId: VideoId) {
  const { rows } = await db.query<{ content: unknown }>(
    `SELECT (SELECT content FROM artifacts a WHERE a.video_id=v.id AND kind='scene_plan' ORDER BY version DESC LIMIT 1) AS content
 FROM videos v WHERE brand_id=$1 AND v.id<>$2 AND state IN ('published','measured')
 ORDER BY (SELECT max(id) FROM video_events e WHERE e.video_id=v.id AND to_state='published') DESC LIMIT 10`,
    [brandId, videoId],
  );
  return rows
    .filter((r) => r.content !== null)
    .map((r) => order.parse(r.content).scenes.map((s) => s.component));
}
