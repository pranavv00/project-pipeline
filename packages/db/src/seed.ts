import {
  BrandId,
  BrandProfile,
  DEFAULT_AUTONOMY_MODE,
  StyleId,
  StyleSpec,
  type Language,
} from "@studio/core";
import type { Db } from "./client";

/** Fixed ids, so seeding twice changes nothing and fixtures can refer to them. */
export const DEMO_BRAND_ID = BrandId.parse("d3300000-0000-4000-8000-000000000001");
export const NEWS_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000011");
export const EXPLAINER_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000012");

const newsIn24Hours = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 45, max: 75 },
  beats: [
    {
      name: "hook",
      purpose: "The single most surprising fact of the day, in under 3 seconds",
      share: 0.08,
    },
    {
      name: "rundown",
      purpose: "Three stories, one headline card and one number each",
      share: 0.62,
    },
    { name: "why it matters", purpose: "What changes for a developer this week", share: 0.2 },
    { name: "sign-off", purpose: "Tomorrow's tease and the follow ask", share: 0.1 },
  ],
  pacing: "A new visual every 2 to 4 seconds. No scene longer than 6 seconds.",
  captionStyle: "word_by_word",
  components: [
    "headline_card",
    "kinetic_captions",
    "lower_third",
    "stat_callout",
    "bullet_list",
    "device_mockup",
    "timeline",
    "source_card",
    "end_card",
  ],
  titlePattern: "<top story in 6 words or fewer> + 2 more | Tech in 24",
  notes:
    "Each story names its source on screen. Numbers are shown as a stat callout, never only spoken.",
});

const explainerWithCharts = StyleSpec.parse({
  format: "long",
  aspects: ["16:9", "9:16"],
  lengthSec: { min: 90, max: 150 },
  beats: [
    {
      name: "hook",
      purpose: "A question the viewer already half-asks, with the answer promised",
      share: 0.07,
    },
    { name: "context", purpose: "What happened and who is involved", share: 0.2 },
    { name: "the numbers", purpose: "Two or three charts that carry the argument", share: 0.38 },
    { name: "what it means", purpose: "The consequence, with one comparison", share: 0.25 },
    { name: "sign-off", purpose: "One-line summary and the follow ask", share: 0.1 },
  ],
  pacing: "A chart holds for 6 to 10 seconds while it builds. Text scenes hold 3 to 5 seconds.",
  captionStyle: "phrase_block",
  components: [
    "headline_card",
    "kinetic_captions",
    "stat_callout",
    "bar_chart",
    "line_chart",
    "comparison",
    "bullet_list",
    "quote_card",
    "code_block",
    "map_callout",
    "source_card",
    "end_card",
  ],
  titlePattern: "Why <subject> <did the surprising thing>, in <N> charts",
  notes: "Every chart cites its data source in a source card or footer.",
});

/** The demo brand's styles by slug, for previews and tests. */
export const DEMO_STYLE_SPECS = {
  "news-in-24-hours": newsIn24Hours,
  "explainer-with-charts": explainerWithCharts,
} as const;

const demoProfile = BrandProfile.parse({
  niche: "Daily tech and AI news",
  audience: "Developers and tech-curious professionals in India, 18 to 35",
  tone: "Clear, quick and a little dry. Explains, never hypes. No clickbait a viewer would feel cheated by.",
  timezone: "Asia/Kolkata",
  voice: {
    provider: "fake",
    voiceId: "demo-en",
    toneNotes: "Newsreader pace, about 165 words a minute",
  },
  designTokens: "demo",
  postingSlots: [
    { platform: "youtube", days: [0, 1, 2, 3, 4, 5, 6], time: "18:30" },
    { platform: "instagram", days: [0, 1, 2, 3, 4, 5, 6], time: "21:00" },
  ],
  bannedTopics: [
    "party politics and elections",
    "celebrity gossip",
    "crypto price predictions",
    "medical or financial advice",
    "unverified leaks about named people",
  ],
  sources: {
    // Fixture ids. Replace with real tracked channels before a live research run.
    youtubeChannels: [
      { channelId: "UCfixtureTechDaily0000001", name: "Fixture Tech Daily" },
      { channelId: "UCfixtureDevWeekly0000002", name: "Fixture Dev Weekly" },
      { channelId: "UCfixtureAIExplained00003", name: "Fixture AI Explained" },
      { channelId: "UCfixtureGadgetDesk000004", name: "Fixture Gadget Desk" },
    ],
    youtubeChart: { regionCode: "IN", videoCategoryId: "28" },
    rssFeeds: [
      { url: "https://techcrunch.com/feed/", name: "TechCrunch" },
      { url: "https://www.theverge.com/rss/index.xml", name: "The Verge" },
    ],
    subreddits: ["technology", "artificial"],
    hackerNews: true,
    instagramAccounts: ["fixture_tech_daily", "fixture_ai_explained"],
  },
  pronunciation: {
    AI: "A I",
    API: "A P I",
    GPT: "G P T",
    GPU: "G P U",
    LLM: "L L M",
    OpenAI: "Open A I",
    nginx: "engine x",
    Kubernetes: "koo-ber-net-eez",
  },
  dailyTopics: { min: 3, max: 5 },
  dailyVideos: 1,
});

const DEMO_LANGUAGE: Language = "en";

/**
 * The demo brand: a daily tech news channel in English with two styles.
 * Runs as an upsert, so it is safe on every start. It never touches the
 * autonomy mode of a brand that already exists.
 */
export async function seedDemo(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const styles = [
      {
        id: NEWS_STYLE_ID,
        slug: "news-in-24-hours",
        name: "News in 24 hours",
        description: "A fast rundown of the day's three biggest tech stories.",
        spec: newsIn24Hours,
      },
      {
        id: EXPLAINER_STYLE_ID,
        slug: "explainer-with-charts",
        name: "Explainer with charts",
        description: "One story explained through two or three charts.",
        spec: explainerWithCharts,
      },
    ];
    for (const style of styles) {
      await tx.query(
        `INSERT INTO styles (id, slug, name, description, spec)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (id) DO UPDATE
           SET slug = EXCLUDED.slug, name = EXCLUDED.name, description = EXCLUDED.description,
               spec = EXCLUDED.spec, updated_at = now()`,
        [style.id, style.slug, style.name, style.description, JSON.stringify(style.spec)],
      );
    }

    await tx.query(
      `INSERT INTO brands (id, slug, name, language, autonomy_mode, profile)
       VALUES ($1, 'demo', 'Tech in 24', $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, language = EXCLUDED.language,
             profile = EXCLUDED.profile || jsonb_strip_nulls(jsonb_build_object(
               'dailyStartTime', brands.profile->'dailyStartTime',
               'dailyVideos', brands.profile->'dailyVideos',
               'timezone', brands.profile->'timezone')),
             updated_at = now()`,
      [DEMO_BRAND_ID, DEMO_LANGUAGE, DEFAULT_AUTONOMY_MODE, JSON.stringify(demoProfile)],
    );

    for (const style of styles) {
      await tx.query(
        "INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [DEMO_BRAND_ID, style.id],
      );
    }
  });
}
