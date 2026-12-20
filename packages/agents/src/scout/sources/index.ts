import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { fetchHttp, fixtureHttp } from "../http";
import type { InstagramDiscovery, ResearchSource } from "../types";
import { hackerNews } from "./hackernews";
import { metered, type Ledger } from "../quota";
import { xPosts, googleSearch, syndicated } from "./feeds";
export * from "./feeds";
export * from "./instagram";
import { instagram } from "./instagram";
import { reddit } from "./reddit";
import { rss } from "./rss";
import { youtubeChannels, youtubeChart } from "./youtube";

export { hackerNews, instagram, reddit, rss, youtubeChannels, youtubeChart };

/** Bind daily limits to all live clients, including calls shared across brands. */
export function liveSources(
  ledger: Ledger,
  env: Record<string, string | undefined> = process.env,
): ResearchSource[] {
  const http = fetchHttp();
  const client = (bucket: string, limit: number) => metered(http, ledger, bucket, limit);
  const yt = client("youtube", 10000);
  const key = env.YOUTUBE_API_KEY || "";
  return [
    youtubeChannels(yt, key),
    youtubeChart(yt, key),
    rss(client("rss", 500)),
    reddit(client("reddit", 500), env),
    hackerNews(client("hackernews", 500)),
    instagram(),
    xPosts(client("x", 50), env.X_BEARER_TOKEN),
    googleSearch(client("cse", 100), env.GOOGLE_CSE_KEY, env.GOOGLE_CSE_ID),
    ...(["google_news", "google_trends", "linkedin"] as const).map((kind) =>
      // 2026-12-21 https://news.google.com/rss/search?q=technology restricts its public
      // feed to personal readers. A separate permission is necessary for Studio.
      kind === "google_news" && env.GOOGLE_NEWS_RSS_LICENSED !== "true"
        ? {
            kind,
            tier: "licensed" as const,
            isConfigured: () => false,
            poll: () => Promise.resolve([]),
          }
        : syndicated(client(kind, 500), kind),
    ),
  ].map((s) => ({ ...s, tier: s.tier ?? "official", origin: "live", timeoutMs: 180000 }));
}

const media = z.object({
  business_discovery: z.object({
    id: z.string(),
    media: z.object({
      data: z.array(
        z.object({
          id: z.string(),
          caption: z.string(),
          permalink: z.string(),
          timestamp: z.string(),
          like_count: z.number(),
          comments_count: z.number(),
        }),
      ),
    }),
  }),
});
export const HTTP_FIXTURES = fileURLToPath(new URL("../../../fixtures/http/", import.meta.url));
/** Build offline adapters using only the supplied fixture directory. */
export function fixtureSources(dir = HTTP_FIXTURES): ResearchSource[] {
  const http = fixtureHttp(dir);
  const discover: InstagramDiscovery = async (username) => {
    if (!/^[a-z0-9_.]+$/i.test(username)) throw new Error("Unknown fixture account");
    const account = media.parse(
      JSON.parse(await readFile(join(dir, username + ".json"), "utf8")),
    ).business_discovery;
    return account.media.data.map((p) => ({
      source: "instagram",
      sourceItemId: p.id,
      title: p.caption,
      url: p.permalink,
      publishedAt: new Date(p.timestamp).toISOString(),
      authorId: account.id,
      stats: { likes: p.like_count, comments: p.comments_count },
    }));
  };
  return [
    youtubeChannels(http, "fixture", false),
    youtubeChart(http, "fixture"),
    rss(http),
    reddit(http, {
      REDDIT_CLIENT_ID: "fixture",
      REDDIT_CLIENT_SECRET: "fixture",
      REDDIT_USER_AGENT: "fixture",
    }),
    hackerNews(http),
    instagram(discover),
  ].map((s) => ({ ...s, origin: "recorded", tier: "official" }));
}

/** Replay additional feeds for the demo without modifying the operator's stored brand or URL map. */
export function wideFixtures(dir = HTTP_FIXTURES): ResearchSource[] {
  const http = fixtureHttp(join(dir, "wide"));
  const sources = [
    xPosts(http, "fixture"),
    googleSearch(http, "fixture", "demo"),
    syndicated(http, "google_news"),
    syndicated(http, "google_trends"),
    syndicated(http, "linkedin"),
  ];
  return sources.map((source) => ({
    ...source,
    origin: "recorded",
    isConfigured: (b) => b.slug === "demo" || source.isConfigured(b),
    poll: (b) =>
      source.poll(
        b.slug !== "demo"
          ? b
          : {
              ...b,
              profile: {
                ...b.profile,
                sources: {
                  ...b.profile.sources,
                  queries: ["india tech"],
                  xAccountIds: ["71"],
                  xListIds: ["82"],
                  googleNewsTopics: ["TECH"],
                  googleTrendsRegion: "IN",
                  linkedinFeeds: ["https://publisher.example/feed"],
                },
              },
            },
      ),
  }));
}
