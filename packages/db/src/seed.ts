import {
  COMPONENT_IDS,
  BrandId,
  BrandProfile,
  DEFAULT_AUTONOMY_MODE,
  StyleId,
  StyleSpec,
  type Language,
  type Surface,
} from "@studio/core";
import { isDeepStrictEqual } from "node:util";
import { runAsOwner, type Db, type Queryable } from "./client";

/** Fixed ids, so seeding twice changes nothing and fixtures can refer to them. */
export const DEMO_BRAND_ID = BrandId.parse("d3300000-0000-4000-8000-000000000001");
export const NEWS_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000011");
export const EXPLAINER_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000012");
/** The five style looks from docs/research/video-styles.md, in its ranked order. */
export const ONE_CHART_PROOF_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000021");
export const POLICY_TO_WALLET_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000022");
export const MYTH_VS_LEDGER_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000023");
export const MINUTE_IN_CODE_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000024");
export const DOCUMENTARY_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000031");
export const PAPER_TRAIL_STYLE_ID = StyleId.parse("d3300000-0000-4000-8000-000000000025");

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

/*
 * The five styles built from docs/research/video-styles.md. Each names its
 * look in @studio/render (`look`), so its videos wear that look's palette,
 * type, motion and captions with the brand's name and handle. They are seeded
 * as library styles; no brand adopts them yet.
 */

const oneChartProof = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 30, max: 50 },
  beats: [
    {
      name: "hook",
      purpose: "The unexpected ratio or gap, said on frame one, with the chart's outline",
      share: 0.1,
    },
    { name: "setup", purpose: "The axes, units and timeframe in plain words", share: 0.18 },
    {
      name: "reveal",
      purpose: "The hero chart builds, context first and the outlier last; let it breathe",
      share: 0.4,
    },
    {
      name: "takeaway",
      purpose: "What caused the gap or what it means for the viewer",
      share: 0.22,
    },
    { name: "sign-off", purpose: "The source and a save ask", share: 0.1 },
  ],
  pacing:
    "Slow on purpose: 1.5 to 2.2 cuts per 10 seconds. The hero chart builds for 8 to 14 seconds as the voice names each value.",
  captionStyle: "phrase_block",
  components: [
    "headline_card",
    "bar_chart",
    "line_chart",
    "stat_callout",
    "source_card",
    "end_card",
  ],
  titlePattern: "<the surprising number> in one chart",
  notes:
    "One accent colour, kept for the hero series; everything else is grey. The source and year sit in the chart footer. Hold the finished chart before the end card.",
  look: "one-chart-proof",
});

const policyToWallet = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 50, max: 80 },
  beats: [
    { name: "hook", purpose: "The rupee or percentage change to an everyday bill", share: 0.09 },
    {
      name: "the trigger",
      purpose: "Who announced what, with the date and the source",
      share: 0.17,
    },
    {
      name: "the chain",
      purpose: "Announcement, then cost to industry, then the price you pay",
      share: 0.38,
    },
    { name: "example", purpose: "A worked rupee example, labelled as an example", share: 0.24 },
    {
      name: "sign-off",
      purpose: "The effective date, who is and is not affected, and the follow ask",
      share: 0.12,
    },
  ],
  pacing:
    "2 to 2.8 cuts per 10 seconds; each step of the chain holds 3.5 to 5 seconds so the sums register.",
  captionStyle: "phrase_block",
  components: [
    "stat_callout",
    "source_card",
    "flow_chain",
    "worked_math",
    "comparison",
    "end_card",
  ],
  titlePattern: "<rule> : what it costs you",
  notes:
    "Factual, never advice. Cite the circular, notification or budget line and its effective date. Worked examples are always tagged as examples. Lakh and crore grouping.",
  look: "policy-to-wallet",
});

const mythVsLedger = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 40, max: 65 },
  beats: [
    {
      name: "hook",
      purpose: "The popular claim word for word, framed as a claim and stamped at once",
      share: 0.09,
    },
    {
      name: "why believed",
      purpose: "Why the claim sounds true: the part that is real",
      share: 0.16,
    },
    { name: "the check", purpose: "The sourced evidence set against the claim", share: 0.38 },
    {
      name: "nuance",
      purpose: "The real rule and its edge case; honesty over dunking",
      share: 0.25,
    },
    { name: "sign-off", purpose: "A rule of thumb and the share ask", share: 0.12 },
  ],
  pacing: "2.5 to 3.2 cuts per 10 seconds, 3 to 4 second scenes, hard cuts on proof beats.",
  captionStyle: "word_by_word",
  components: [
    "verdict_stamp",
    "headline_card",
    "comparison",
    "stat_callout",
    "source_card",
    "end_card",
  ],
  titlePattern: "<the claim>? Checked.",
  notes:
    "Never states the myth without framing it as a claim being tested. The source card names a primary document, never 'sources say'.",
  look: "myth-vs-ledger",
});

const minuteInCode = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 45, max: 75 },
  beats: [
    { name: "hook", purpose: "What shipped or broke, on a real 3 to 5 line diff", share: 0.08 },
    { name: "the old way", purpose: "The pain it replaces", share: 0.16 },
    {
      name: "the change",
      purpose: "One or two code scenes and the benchmark, with its source",
      share: 0.42,
    },
    { name: "gotcha", purpose: "The limit, the price or the migration risk", share: 0.22 },
    { name: "sign-off", purpose: "Wait, test or ship, in one line", share: 0.12 },
  ],
  pacing:
    "3 to 4 cuts per 10 seconds on text and numbers; a code scene holds 5 to 8 seconds while its lines light up.",
  captionStyle: "word_by_word",
  components: [
    "code_block",
    "headline_card",
    "stat_callout",
    "bullet_list",
    "device_mockup",
    "end_card",
  ],
  titlePattern: "<thing> just <changed>: what to do",
  notes:
    "Code lines stay under 38 characters in 9:16. Benchmarks name their hardware, dataset and source. Captions keep code terms in their own case.",
  look: "minute-in-code",
});

const paperTrail = StyleSpec.parse({
  format: "short",
  aspects: ["9:16", "16:9"],
  lengthSec: { min: 50, max: 80 },
  beats: [
    {
      name: "hook",
      purpose: "The page and the phrase that matters, highlighted as it is read",
      share: 0.09,
    },
    { name: "source anchor", purpose: "Which document, who issued it and when", share: 0.14 },
    {
      name: "excerpt decode",
      purpose: "Two or three passages turned into plain words",
      share: 0.45,
    },
    {
      name: "implication",
      purpose: "What actually changes, with one number or comparison",
      share: 0.22,
    },
    { name: "sign-off", purpose: "Read the full document, linked below", share: 0.1 },
  ],
  pacing:
    "1.8 to 2.4 cuts per 10 seconds: the viewer reads the highlighted words while the voice reads them.",
  captionStyle: "phrase_block",
  components: [
    "document_highlight",
    "source_card",
    "quote_card",
    "bullet_list",
    "stat_callout",
    "end_card",
  ],
  titlePattern: "Page <N> of <document> says <finding>",
  notes:
    "Quotes are exact and never paraphrased inside quotation marks. The document's title, issuer, section and date are on screen.",
  look: "paper-trail",
});

/** The demo brand's styles by slug, for previews and tests. */
export const DEMO_STYLE_SPECS = {
  "news-in-24-hours": newsIn24Hours,
  "explainer-with-charts": explainerWithCharts,
} as const;

/** The library styles with a look, by slug: seeded for every brand to adopt, adopted by none. */
export const LOOK_STYLE_SPECS = {
  "one-chart-proof": oneChartProof,
  "policy-to-wallet": policyToWallet,
  "myth-vs-ledger": mythVsLedger,
  "minute-in-code": minuteInCode,
  "paper-trail": paperTrail,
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

/** A film drawn entirely in code. No brand gets it by default: `pnpm studio film` asks for it. */
const documentary = StyleSpec.parse({
  format: "film",
  aspects: ["16:9"],
  lengthSec: { min: 150, max: 330 },
  beats: [
    { name: "cold open", purpose: "One scene from the story, already in motion", share: 0.1 },
    { name: "chapters", purpose: "One idea and one tension each, in order of time", share: 0.8 },
    { name: "epilogue", purpose: "What it means now, and who carried it here", share: 0.1 },
  ],
  pacing: "A new picture at least every 6 seconds, moving on the word that names it.",
  captionStyle: "phrase_block",
  components: COMPONENT_IDS.filter((id) => id !== "end_card"),
  titlePattern: "<Subject>: <what it cost or changed>",
  notes: "Every picture is drawn by code. People are initials and dates, never a face.",
});

const BUILTIN_STYLES = [
  {
    id: DOCUMENTARY_STYLE_ID,
    slug: "documentary",
    name: "Documentary",
    description: "A film in chapters, each era in its own look, score and sound.",
    spec: documentary,
  },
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
  {
    id: ONE_CHART_PROOF_STYLE_ID,
    slug: "one-chart-proof",
    name: "One-chart proof",
    description: "One surprising number, proved by a single chart that builds as it is explained.",
    spec: oneChartProof,
  },
  {
    id: POLICY_TO_WALLET_STYLE_ID,
    slug: "policy-to-wallet",
    name: "Policy to wallet",
    description: "How a rule or rate change reaches an ordinary bill, step by step, in rupees.",
    spec: policyToWallet,
  },
  {
    id: MYTH_VS_LEDGER_STYLE_ID,
    slug: "myth-vs-ledger",
    name: "Myth vs ledger",
    description: "A viral claim, checked against the primary source and stamped with the verdict.",
    spec: mythVsLedger,
  },
  {
    id: MINUTE_IN_CODE_STYLE_ID,
    slug: "minute-in-code",
    name: "Minute in code",
    description: "A release or outage explained on real code, with the catch.",
    spec: minuteInCode,
  },
  {
    id: PAPER_TRAIL_STYLE_ID,
    slug: "paper-trail",
    name: "Paper trail",
    description: "One primary document decoded, its key words highlighted as they are read.",
    spec: paperTrail,
  },
] as const;

const DEMO_BRAND_STYLE_IDS = [NEWS_STYLE_ID, EXPLAINER_STYLE_ID] as const;

async function stylesHasWorkspaceId(db: Queryable): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'styles' AND column_name = 'workspace_id'`,
  );
  return rows.length > 0;
}

/**
 * Upserts the built-in library styles with `workspace_id = NULL` so every
 * workspace can read and adopt them while `studio_app` cannot modify them.
 */
export async function seedBuiltinStyles(db: Db): Promise<void> {
  await runAsOwner(db, (owner) =>
    owner.transaction(async (tx) => {
      const scoped = await stylesHasWorkspaceId(tx);
      for (const style of BUILTIN_STYLES) {
        if (scoped) {
          await tx.query(
            `INSERT INTO styles (id, workspace_id, slug, name, description, spec)
             VALUES ($1, NULL, $2, $3, $4, $5::jsonb)
             ON CONFLICT (id) DO UPDATE
               SET workspace_id = NULL, slug = EXCLUDED.slug, name = EXCLUDED.name,
                   description = EXCLUDED.description, spec = EXCLUDED.spec, updated_at = now()`,
            [style.id, style.slug, style.name, style.description, JSON.stringify(style.spec)],
          );
        } else {
          await tx.query(
            `INSERT INTO styles (id, slug, name, description, spec)
             VALUES ($1, $2, $3, $4, $5::jsonb)
             ON CONFLICT (id) DO UPDATE
               SET slug = EXCLUDED.slug, name = EXCLUDED.name,
                   description = EXCLUDED.description, spec = EXCLUDED.spec, updated_at = now()`,
            [style.id, style.slug, style.name, style.description, JSON.stringify(style.spec)],
          );
        }
      }
    }),
  );
}

async function builtinStylesMatch(db: Queryable): Promise<boolean> {
  const scoped = await stylesHasWorkspaceId(db);
  const { rows } = await db.query<{
    id: string;
    workspace_id?: string | null;
    slug: string;
    name: string;
    description: string;
    spec: unknown;
  }>(
    scoped
      ? `SELECT id, workspace_id, slug, name, description, spec
           FROM styles
          WHERE id = ANY($1::uuid[]) AND workspace_id IS NULL`
      : `SELECT id, slug, name, description, spec
           FROM styles
          WHERE id = ANY($1::uuid[])`,
    [BUILTIN_STYLES.map((s) => s.id)],
  );
  if (rows.length !== BUILTIN_STYLES.length) return false;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return BUILTIN_STYLES.every((style) => {
    const row = byId.get(style.id);
    return (
      row !== undefined &&
      (!scoped || row.workspace_id === null) &&
      row.slug === style.slug &&
      row.name === style.name &&
      row.description === style.description &&
      isDeepStrictEqual(row.spec, style.spec)
    );
  });
}

/** Inserts the demo brand and adopts its two built-in styles in the bound workspace. */
export async function seedDemoBrand(
  db: Db,
  brand: { id: BrandId; slug: string; name: string } = {
    id: DEMO_BRAND_ID,
    slug: "demo",
    name: "Tech in 24",
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO brands (id, slug, name, language, autonomy_mode, profile)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        brand.id,
        brand.slug,
        brand.name,
        DEMO_LANGUAGE,
        DEFAULT_AUTONOMY_MODE,
        JSON.stringify(demoProfile),
      ],
    );

    for (const styleId of DEMO_BRAND_STYLE_IDS) {
      await tx.query(
        "INSERT INTO brand_styles (brand_id, style_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [brand.id, styleId],
      );
    }
  });
}

/**
 * The demo brand: a daily tech news channel in English with two styles.
 * Leave existing brand settings and profile edits intact on startup.
 */
export async function seedDemo(db: Db, surface: Surface = "desktop"): Promise<void> {
  if (!(await builtinStylesMatch(db))) await seedBuiltinStyles(db);
  // A hosted start belongs to no workspace, so there is nobody to give a demo brand to.
  if (surface === "desktop") await seedDemoBrand(db);
}
