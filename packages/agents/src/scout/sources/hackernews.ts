import { SourceItem } from "@studio/core";
import { z } from "zod";
import { getJson } from "../http";
import type { HttpClient, ResearchSource } from "../types";

const base = "https://hacker-news.firebaseio.com/v0/";
const story = z.object({
  type: z.literal("story"),
  id: z.number(),
  by: z.string(),
  time: z.number(),
  title: z.string(),
  url: z.string().optional(),
  score: z.number(),
  descendants: z.number().optional(),
  dead: z.literal(false).optional(),
  deleted: z.literal(false).optional(),
});
/** Read the first ten top story IDs and skip deleted or unavailable stories. */
export function hackerNews(http: HttpClient): ResearchSource {
  return {
    kind: "hackernews",
    isConfigured: (b) => b.profile.sources.hackerNews,
    async poll() {
      // https://github.com/HackerNews/API
      const ids = z.array(z.number()).parse(await getJson(http, base + "topstories.json"));
      const items = await Promise.all(
        ids.slice(0, 10).map((id) => getJson(http, base + "item/" + id + ".json")),
      );
      return items.flatMap((raw) => {
        const result = story.safeParse(raw);
        if (!result.success) return [];
        const s = result.data;
        return [
          SourceItem.parse({
            source: "hackernews",
            sourceItemId: String(s.id),
            url: s.url || "https://news.ycombinator.com/item?id=" + s.id,
            title: s.title,
            author: s.by,
            authorId: s.by,
            publishedAt: new Date(s.time * 1000).toISOString(),
            stats: { points: s.score, comments: s.descendants },
          }),
        ];
      });
    },
  };
}
