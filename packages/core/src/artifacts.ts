import { z } from "zod";

/**
 * What a video is made of. Each kind is stored as a versioned row in
 * `artifacts`; a rework adds a version and never overwrites one.
 */
export const ARTIFACT_KINDS = [
  "brief",
  "script",
  "scene_plan",
  "voice",
  "captions",
  "music",
  "render",
  "frame_check",
  "package",
  "thumbnail",
] as const;
export const ArtifactKind = z.enum(ARTIFACT_KINDS);
export type ArtifactKind = z.infer<typeof ArtifactKind>;
