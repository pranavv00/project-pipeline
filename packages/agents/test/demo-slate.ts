import type { CandidateScores, SourceItem } from "@studio/core";

/**
 * The demo slate the recordings in `fixtures/agents/` were written for. The
 * scout and analyst recordings are keyed by these source item ids; the editor
 * recording by the hash of the whole slate (see `editorFixtureKey`).
 */
export const DEMO_SLATE: { item: SourceItem; scores: CandidateScores }[] = [
  {
    item: {
      source: "youtube_channel",
      sourceItemId: "fxTD-kestrel3",
      url: "https://www.youtube.com/watch?v=fxTD-kestrel3",
      title: "Kestrel 3 goes open-weight, and its API price drops by half",
      summary:
        "Kestrel Labs released the weights of its Kestrel 3 coding model under the Apache 2.0 licence and cut hosted API prices by 50 percent.",
      author: "Fixture Tech Daily",
      authorId: "UCfixtureTechDaily0000001",
      publishedAt: "2026-12-20T14:00:00Z",
      durationSec: 412,
      stats: { views: 412_000, likes: 21_000, comments: 1_900 },
    },
    scores: { outlier: 6.2, velocity: 9_800, fit: 9.5, novelty: 0.71, total: 91 },
  },
  {
    item: {
      source: "hackernews",
      sourceItemId: "hn-41870211",
      url: "https://news.ycombinator.com/item?id=41870211",
      title: "We moved our inference fleet to ARM servers and cut the bill by 60%",
      summary:
        "A write-up from a mid-size startup on porting model serving from x86 GPU boxes to ARM CPU instances.",
      author: "hn user infra_amit",
      publishedAt: "2026-12-20T09:30:00Z",
      stats: { points: 812, comments: 340 },
    },
    scores: { outlier: null, velocity: null, fit: 8, novelty: 0.64, total: 74 },
  },
  {
    item: {
      source: "rss",
      sourceItemId: "vg-dpdp-rules-2027",
      url: "https://www.theverge.com/fixture/dpdp-rules-2027",
      title:
        "India's data protection rules start applying to apps on 1 January: what changes for developers",
      summary:
        "From 1 January, apps that collect personal data from Indian users must ask for consent in plain language, name a grievance officer and report breaches within 72 hours.",
      author: "The Verge",
      publishedAt: "2026-12-20T18:15:00Z",
      stats: {},
    },
    scores: { outlier: null, velocity: null, fit: 9, novelty: 0.83, total: 79 },
  },
  {
    item: {
      source: "reddit",
      sourceItemId: "r-technology-1hq7x2",
      url: "https://www.reddit.com/r/technology/comments/1hq7x2/",
      title: "Celebrity gossip: leaked messages from a star founder's group chat",
      summary:
        "Screenshots posted by an anonymous account claim to show a founder arguing with investors.",
      author: "u/throwaway_9921",
      publishedAt: "2026-12-20T20:40:00Z",
      stats: { points: 15_400, comments: 2_100 },
    },
    scores: { outlier: null, velocity: 3_100, fit: 1, novelty: 0.9, total: 58 },
  },
  {
    item: {
      source: "youtube_chart",
      sourceItemId: "fxCH-budget5g",
      url: "https://www.youtube.com/watch?v=fxCH-budget5g",
      title: "Budget 5G phone launches in India at ₹9,999 with a 6,000 mAh battery",
      summary: "Unboxing and first look at a new budget 5G phone from a fixture brand.",
      author: "Fixture Gadget Desk",
      authorId: "UCfixtureGadgetDesk000004",
      publishedAt: "2026-12-21T04:30:00Z",
      durationSec: 540,
      stats: { views: 980_000, likes: 40_000, comments: 6_200 },
    },
    scores: { outlier: 2.1, velocity: 31_000, fit: 6.5, novelty: 0.42, total: 63 },
  },
  {
    item: {
      source: "rss",
      sourceItemId: "tc-ec-ai-labels",
      url: "https://techcrunch.com/fixture/ec-ai-labels",
      title:
        "Election Commission asks platforms to label AI-made campaign videos within three hours",
      summary:
        "The order gives social platforms three hours to label or remove synthetic campaign content after a complaint, and applies during the model code of conduct.",
      author: "TechCrunch",
      publishedAt: "2026-12-20T11:00:00Z",
      stats: {},
    },
    scores: { outlier: null, velocity: null, fit: 7, novelty: 0.88, total: 69 },
  },
];
