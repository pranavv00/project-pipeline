import { z } from "zod";
import { ComponentId } from "./components";
import { LookPackId } from "./look-pack";

export const Language = z.enum(["en", "hi", "hinglish"]);
export type Language = z.infer<typeof Language>;

export const Platform = z.enum(["youtube", "instagram"]);
export type Platform = z.infer<typeof Platform>;

/**
 * How much the operator signs off.
 * - approve_all: the operator approves each topic and each finished video.
 * - approve_flagged: the operator approves only videos that had any review score under 4.
 * - automatic: a video that passes review is scheduled without the operator.
 *
 * Sensitive topics, an exhausted review loop and an unavailable or unsure
 * reviewer go to the operator in every mode.
 */
export const AutonomyMode = z.enum(["approve_all", "approve_flagged", "automatic"]);
export type AutonomyMode = z.infer<typeof AutonomyMode>;

/** New brands start here until the operator has seen enough to loosen it. */
export const DEFAULT_AUTONOMY_MODE: AutonomyMode = "approve_all";

export const AspectRatio = z.enum(["9:16", "16:9"]);
export type AspectRatio = z.infer<typeof AspectRatio>;

/** A weekly posting time in the brand's own timezone. Day 0 is Sunday. */
export const PostingSlot = z.object({
  platform: Platform,
  days: z.array(z.int().min(0).max(6)).min(1),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM, 24-hour"),
});
export type PostingSlot = z.infer<typeof PostingSlot>;

/** What the scout polls for this brand. Every source is an official API or a public feed. */
export const BrandSources = z.object({
  queries: z.array(z.string().trim().min(1)).optional(),
  xAccountIds: z.array(z.string().regex(/^\d+$/)).optional(),
  xListIds: z.array(z.string().regex(/^\d+$/)).optional(),
  linkedinCompanies: z.array(z.string().regex(/^[a-zA-Z0-9_-]+$/)).optional(),
  linkedinFeeds: z.array(z.url({ protocol: /^https$/ })).optional(),
  googleNewsTopics: z.array(z.string().regex(/^[a-zA-Z0-9_-]+$/)).optional(),
  googleTrendsRegion: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  instagramHashtags: z.array(z.string().regex(/^[\p{L}\p{M}\p{N}_]+$/u)).optional(),
  /** Only owned media cleared for temporary processing and vision analysis. */
  watchMediaIds: z.array(z.string().regex(/^\d+$/)).optional(),
  pagesPerQuery: z.int().min(1).max(100).optional(),
  youtubeChannels: z.array(z.object({ channelId: z.string(), name: z.string() })).default([]),
  youtubeChart: z
    .object({ regionCode: z.string().length(2), videoCategoryId: z.string() })
    .nullable()
    .default(null),
  rssFeeds: z.array(z.object({ url: z.url(), name: z.string() })).default([]),
  subreddits: z.array(z.string()).default([]),
  hackerNews: z.boolean().default(false),
  /** Usernames read through Instagram Business Discovery. Never scraped. */
  instagramAccounts: z.array(z.string()).default([]),
});
export type BrandSources = z.infer<typeof BrandSources>;

export const VoiceConfig = z.object({
  provider: z.string(),
  voiceId: z.string(),
  toneNotes: z.string().default(""),
});
export type VoiceConfig = z.infer<typeof VoiceConfig>;

/** The record every agent reads before it works on a brand. Stored in `brands.profile`. */
export const BrandProfile = z.object({
  niche: z.string().min(1),
  audience: z.string().min(1),
  tone: z.string().min(1),
  timezone: z.string().default("Asia/Kolkata"),
  /** Morning leaves time for review before evening posting slots. */
  dailyStartTime: PostingSlot.shape.time.default("07:00"),
  voice: VoiceConfig,
  /** Names a token file in `@studio/render`. Each brand has its own look. */
  designTokens: z.string().min(1),
  postingSlots: z.array(PostingSlot).min(1),
  bannedTopics: z.array(z.string()).default([]),
  sources: BrandSources,
  collectors: z
    .strictObject({
      instagram: z.boolean().optional(),
      x: z.boolean().optional(),
      linkedin: z.boolean().optional(),
      video: z.boolean().optional(),
    })
    .optional(),
  /** Spoken form for words the voice gets wrong, such as "GPT" or a founder's name. */
  pronunciation: z.record(z.string(), z.string()).default({}),
  /** How many topics the editor-in-chief should approve per day. */
  dailyTopics: z.object({ min: z.int().min(0), max: z.int().min(1) }).default({ min: 3, max: 5 }),
  /** Maximum temporary analyses per local day. Defaults to twenty. */
  dailyWatchBudget: z.int().min(0).optional(),
  /** How many approved topics go into production per day. The rest are spares. */
  dailyVideos: z.int().min(1).default(1),
});
export type BrandProfile = z.infer<typeof BrandProfile>;

/** A named format a brand can adopt. Stored in `styles.spec`. */
export const StyleSpec = z.object({
  format: z.enum(["short", "long", "film"]),
  lookPacks: z.array(LookPackId).min(1).optional(),
  aspects: z.array(AspectRatio).min(1),
  lengthSec: z.object({ min: z.number().positive(), max: z.number().positive() }),
  /** The beat structure, in order. `share` is the fraction of the runtime a beat takes. */
  beats: z
    .array(z.object({ name: z.string(), purpose: z.string(), share: z.number().positive().max(1) }))
    .min(2),
  pacing: z.string(),
  captionStyle: z.enum(["word_by_word", "phrase_block"]),
  /** The only components the scene planner may use for this style. */
  components: z.array(ComponentId).min(3),
  titlePattern: z.string(),
  notes: z.string().default(""),
  /**
   * Names a style look in `@studio/render`. When set, this style's videos
   * use the look's tokens (palette, type, motion, grammar) with the brand's
   * name and handle; when not, they use the brand's own tokens.
   */
  look: z.string().min(1).optional(),
});
export type StyleSpec = z.infer<typeof StyleSpec>;
