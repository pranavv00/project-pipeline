import { z } from "zod";

/**
 * What a video is made of. Each kind is stored as a versioned row in
 * `artifacts`; a rework adds a version and never overwrites one.
 */
export const ARTIFACT_KINDS = [
  "brief",
  // The editor-in-chief's answer on this idea, kept so a retried activity never asks twice.
  "ruling",
  "script",
  "scene_plan",
  "voice",
  "captions",
  "music",
  "render",
  "frame_check",
  "package",
  "thumbnail",
  // Footage mode: schemas in footage.ts.
  "source_clip",
  "cut_list",
  "framing",
  "transcript",
  "edit_plan",
  "subtitles",
  "sound_mix",
  "craft_check",
  // Films: one outline, then a script and a plan per chapter (the variant is the chapter id).
  "film_target",
  "film_outline",
  "chapter_script",
  "chapter_plan",
  "script_refused",
  "plan_refused",
] as const;
export const ArtifactKind = z.enum(ARTIFACT_KINDS);
export type ArtifactKind = z.infer<typeof ArtifactKind>;
