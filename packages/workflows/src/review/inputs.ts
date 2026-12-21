import { z } from "zod";
import {
  CaptionToken,
  ComponentId,
  RenderedVideo,
  Script,
  type BrandId,
  type VideoId,
} from "@studio/core";
import { getLatestArtifact, type Queryable } from "@studio/db";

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

/** Project production artifacts into separate machine evidence and viewer captions. */
export async function production(db: Queryable, id: VideoId) {
  const script = await getLatestArtifact(db, id, "script");
  const plan = await getLatestArtifact(db, id, "scene_plan");
  const captions =
    (await getLatestArtifact(db, id, "captions")) ?? (await getLatestArtifact(db, id, "voice"));
  const portrait = await getLatestArtifact(db, id, "render", "9:16");
  const landscape = await getLatestArtifact(db, id, "render", "16:9");
  if (!script || !plan || !captions || !portrait) return;
  const ref = (a: typeof portrait, aspect: RenderedVideo["aspect"]) => ({
    aspect,
    id: a.id,
    version: a.version,
  });
  const instagram = ref(portrait, "9:16");
  const renders = { instagram, youtube: landscape ? ref(landscape, "16:9") : instagram };
  const media = (landscape ? [portrait, landscape] : [portrait]).map((a) => {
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
  const styleVersion = portrait.meta.styleVersion;
  const written = Script.parse(script.content);
  return {
    script: written,
    media,
    renders,
    styleVersion: typeof styleVersion === "string" ? styleVersion : written.styleSlug,
    signature: [script.id, plan.id, captions.id, portrait.id, landscape?.id].join("/"),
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

/** One latest scene order for each of the ten most recently published videos. */
export async function lastOrders(db: Queryable, brandId: BrandId, videoId: VideoId) {
  const { rows } = await db.query<{ content: unknown }>(
    `SELECT (SELECT content FROM artifacts a WHERE a.video_id=v.id AND kind='scene_plan' ORDER BY version DESC LIMIT 1) AS content
 FROM videos v WHERE brand_id=$1 AND v.id<>$2 AND state IN ('published','measured')
 ORDER BY (SELECT max(id) FROM video_events e WHERE e.video_id=v.id AND to_state='published') DESC LIMIT 10`,
    [brandId, videoId],
  );
  return rows.map((r) => order.parse(r.content).scenes.map((s) => s.component));
}
