import { z } from "zod";
import { ArtifactId } from "./ids";
import { AspectRatio } from "./brand";
import { normalizeText } from "./text";
import { MAX_YOUTUBE_TAG, MAX_YOUTUBE_TAGS_LENGTH, youtubeTagsLength } from "./copy";

// Strict objects keep private production fields out of the review payload.
// https://zod.dev/api#objects
const text = z.string().trim().min(1);
const title = text.max(59);
export const ThumbnailText = text
  .max(48)
  .refine((s) => normalizeText(s).split(/\s+/u).length <= 4, "Use at most four words");
const distinct = (items: string[]) =>
  new Set(items.map((s) => normalizeText(s).toLowerCase())).size === items.length;
export const PackageDraft = z.strictObject({
  titles: z
    .array(z.strictObject({ title, score: z.int().min(1).max(100) }))
    .length(10)
    .refine((a) => distinct(a.map((t) => t.title)), "Ten different titles required"),
  summary: text,
  tags: z
    .array(text)
    .min(1)
    .refine(
      (tags) => tags.every((t) => t.length > 1 && t.length <= MAX_YOUTUBE_TAG),
      `Each tag needs 2 to ${MAX_YOUTUBE_TAG} characters, or YouTube drops it`,
    )
    .refine(
      (tags) => youtubeTagsLength(tags) <= MAX_YOUTUBE_TAGS_LENGTH,
      `Keep the tags within ${MAX_YOUTUBE_TAGS_LENGTH} characters in all, as YouTube counts them`,
    ),
  hashtags: z.array(z.string().regex(/^#[\p{L}\p{M}\p{N}_]+$/u)).min(1),
  thumbnails: z.array(ThumbnailText).length(3).refine(distinct, "Three different covers required"),
});
export type PackageDraft = z.infer<typeof PackageDraft>;

const reference = z.strictObject({
  aspect: AspectRatio,
  id: ArtifactId,
  version: z.int().positive(),
});
export const VideoPackage = PackageDraft.extend({
  title,
  description: text,
  caption: text,
  styleVersion: text,
  thumbnailKey: text,
  thumbnailKeys: z.array(text).length(3).refine(distinct),
  /** A film is 16:9 only, so it has no Instagram render and is never posted there. */
  renders: z.strictObject({ youtube: reference, instagram: reference.optional() }),
}).refine(
  (p) =>
    p.thumbnailKeys.includes(p.thumbnailKey) &&
    p.title === winningTitle(p) &&
    p.description.includes(p.summary),
  "Invalid package selection",
);
export type VideoPackage = z.infer<typeof VideoPackage>;

/** Highest score wins, breaking ties in the packager's order. */
export function winningTitle(draft: PackageDraft) {
  return draft.titles.reduce((best, t) => (t.score > best.score ? t : best)).title;
}
