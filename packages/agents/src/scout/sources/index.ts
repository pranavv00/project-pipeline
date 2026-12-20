import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { fetchHttp, fixtureHttp } from "../http";
import type { InstagramDiscovery, ResearchSource } from "../types";
import { hackerNews } from "./hackernews";
import { instagram } from "./instagram";
import { reddit } from "./reddit";
import { rss } from "./rss";
import { youtubeChannels, youtubeChart } from "./youtube";

export { hackerNews, instagram, reddit, rss, youtubeChannels, youtubeChart };

/** Build live adapters with optional publisher-provided Instagram discovery. */
export function liveSources(discover?: InstagramDiscovery): ResearchSource[] {
  const http = fetchHttp();
  return [
    youtubeChannels(http),
    youtubeChart(http),
    rss(http),
    reddit(http),
    hackerNews(http),
    instagram(discover),
  ];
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
    youtubeChannels(http, "fixture"),
    youtubeChart(http, "fixture"),
    rss(http),
    reddit(http, {
      REDDIT_CLIENT_ID: "fixture",
      REDDIT_CLIENT_SECRET: "fixture",
      REDDIT_USER_AGENT: "fixture",
    }),
    hackerNews(http),
    instagram(discover),
  ];
}
