import { SourceItem } from "@studio/core";
import { z } from "zod";
import { checkedJson, getJson, type PostClient } from "../http";
import type { ResearchSource } from "../types";

const post = z.object({
  kind: z.literal("t3"),
  data: z.object({
    id: z.string(),
    title: z.string(),
    url: z.string(),
    author: z.string(),
    created_utc: z.number(),
    score: z.number(),
    num_comments: z.number(),
    selftext: z.string().optional(),
  }),
});
/** Read hot posts only when OAuth app credentials and a user agent are configured. */
export function reddit(
  http: PostClient,
  env: Record<string, string | undefined> = process.env,
): ResearchSource {
  const { REDDIT_CLIENT_ID: id, REDDIT_CLIENT_SECRET: secret, REDDIT_USER_AGENT: agent } = env;
  return {
    kind: "reddit",
    isConfigured: (b) => !!(id && secret && agent && b.profile.sources.subreddits.length),
    async poll(b, _media, items = []) {
      if (!id || !secret || !agent) return [];
      // https://github.com/reddit-archive/reddit/wiki/OAuth2
      // https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki
      const response = await http.post(
        "https://www.reddit.com/api/v1/access_token",
        "grant_type=client_credentials",
        {
          Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
          "User-Agent": agent,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      );
      const token = z.object({ access_token: z.string().min(1) }).parse(checkedJson(response));
      // Checked 2026-12-21 https://www.reddit.com/dev/api/#GET_hot
      // https://github.com/reddit-archive/reddit/wiki/JSON
      const subs = b.profile.sources.subreddits.map((s) => encodeURIComponent(s)).join("+");

      let after: string | null | undefined;
      for (let page = 0; page < (b.profile.sources.pagesPerQuery ?? 4); page++) {
        const data = await getJson(
          http,
          "https://oauth.reddit.com/r/" +
            subs +
            "/hot?limit=25&raw_json=1" +
            (after ? "&after=" + encodeURIComponent(after) : ""),
          { "User-Agent": agent, Authorization: "Bearer " + token.access_token },
        );
        const listing = z
          .object({
            data: z.object({ after: z.string().nullable().optional(), children: z.array(post) }),
          })
          .parse(data).data;
        items.push(
          ...listing.children.map(({ data: p }) =>
            SourceItem.parse({
              source: "reddit",
              sourceItemId: p.id,
              title: p.title,
              url: p.url,
              summary: p.selftext,
              author: p.author,
              authorId: p.author,
              publishedAt: new Date(p.created_utc * 1000).toISOString(),
              stats: { points: p.score, comments: p.num_comments },
            }),
          ),
        );
        if (!listing.after || listing.after === after) break;
        after = listing.after;
      }
      return items;
    },
  };
}
