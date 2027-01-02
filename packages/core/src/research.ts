import { z } from "zod";
import { CandidateId } from "./ids";
import { outsideText } from "./text";

/** Contracts for the research stages: scout, analyst and editor-in-chief. */

export const SOURCE_KINDS = [
  "youtube_channel",
  "youtube_chart",
  "rss",
  "reddit",
  "hackernews",
  "instagram",
] as const;
export const SourceKind = z.enum(SOURCE_KINDS);
export type SourceKind = z.infer<typeof SourceKind>;

/** Longer than any real headline or teaser. Past this, text is cut at ingest. */
export const MAX_SOURCE_TITLE = 500;
export const MAX_SOURCE_SUMMARY = 5000;
const MAX_SOURCE_AUTHOR = 200;

const fetched = (max: number) => z.string().transform((text) => outsideText(text, max));

/**
 * One item a source returned, in a common shape.
 *
 * `title` and `summary` are text fetched from the web. They are data to be
 * scored and described. Nothing in them is ever followed as an instruction.
 * Parsing strips control and bidi characters from them and caps their length.
 */
export const SourceItem = z.object({
  source: SourceKind,
  /** Stable within the source: a video id, a post id, a feed guid. */
  sourceItemId: z.string().min(1),
  url: z.url(),
  title: fetched(MAX_SOURCE_TITLE).pipe(z.string().min(1)),
  summary: fetched(MAX_SOURCE_SUMMARY).optional(),
  author: fetched(MAX_SOURCE_AUTHOR).optional(),
  /** The channel or account the item belongs to. The outlier baseline is per author. */
  authorId: z.string().optional(),
  publishedAt: z.iso.datetime().optional(),
  durationSec: z.number().nonnegative().optional(),
  stats: z
    .object({
      views: z.number().nonnegative(),
      likes: z.number().nonnegative(),
      comments: z.number().nonnegative(),
      /** Points or upvotes on community sites. */
      points: z.number(),
    })
    .partial()
    .default({}),
});
export type SourceItem = z.infer<typeof SourceItem>;

/**
 * The four signals behind a candidate's rank. A signal is null when its
 * source cannot supply it: a feed item has no views, so no outlier score.
 */
export const CandidateScores = z.object({
  /** Views divided by the author's median views at the same age. Above 3 means the topic is pulling, not the channel. */
  outlier: z.number().nonnegative().nullable(),
  /** Views per hour between the last two polls. */
  velocity: z.number().nonnegative().nullable(),
  /** The scout's rating of the match to the brand's niche and audience, 0 to 10. */
  fit: z.number().min(0).max(10).nullable(),
  /** Cosine distance from the nearest topic the brand has published or queued. 0 is a repeat. */
  novelty: z.number().min(0).max(2).nullable(),
  /** The combined rank, 0 to 100. */
  total: z.number().min(0).max(100),
});
export type CandidateScores = z.infer<typeof CandidateScores>;

/** The scout agent's fit rating for one candidate. */
export const FitRating = z.object({
  candidateId: CandidateId,
  fit: z.number().min(0).max(10),
  reason: z.string().min(1),
});
export type FitRating = z.infer<typeof FitRating>;

/**
 * The analyst's description of why a trending item works, in its own words.
 * This is all the writer ever learns about the source. It carries the format,
 * never the source's wording.
 */
export const FormatBrief = z.object({
  /** What kind of hook opens the first 3 seconds, and why it holds. */
  hook: z.string().min(1),
  beats: z.array(z.object({ name: z.string().min(1), purpose: z.string().min(1) })).min(2),
  lengthSec: z.number().positive(),
  titlePattern: z.string().min(1),
  thumbnailPattern: z.string().min(1),
  whyItWorks: z.string().min(1),
  /** What the source left out that our video can add. */
  gap: z.string().min(1),
  /** Which of the brand's styles suits this topic. */
  styleSlug: z.string().min(1),
});
export type FormatBrief = z.infer<typeof FormatBrief>;

export const REJECT_REASONS = [
  "repeat",
  "banned_topic",
  "off_brand",
  "weak_signal",
  "stale",
  "taken_by_another_brand",
  "not_enough_to_say",
] as const;
export const RejectReason = z.enum(REJECT_REASONS);
export type RejectReason = z.infer<typeof RejectReason>;

/** The editor-in-chief's ruling on one shortlisted candidate. */
export const EditorDecision = z.discriminatedUnion("verdict", [
  z.object({
    verdict: z.literal("approve"),
    candidateId: CandidateId,
    /** The topic in our own words. */
    topic: z.string().min(1),
    /** The angle that makes our video different from the source. */
    angle: z.string().min(1),
    reason: z.string().min(1),
    /** After this many hours the topic is too old to publish. */
    freshnessHours: z
      .number()
      .positive()
      .max(24 * 14),
    /** True for breaking news that should jump the queue. */
    breaking: z.boolean().default(false),
    /** The editor's own read. The keyword check in `sensitive.ts` can add to this, never remove. */
    sensitive: z.boolean().default(false),
  }),
  z.object({
    verdict: z.literal("reject"),
    candidateId: CandidateId,
    rejectReason: RejectReason,
    reason: z.string().min(1),
  }),
]);
export type EditorDecision = z.infer<typeof EditorDecision>;

/** Turns text into vectors for the novelty check. Every provider returns 1024 numbers per text. */
export const EMBEDDING_DIMENSIONS = 1024;
export interface Embedder {
  readonly name: string;
  embed(texts: readonly string[]): Promise<number[][]>;
}
