import { SourceItem } from "@studio/core";
import type { Brand } from "@studio/db";
import { z } from "zod";
import { getJson } from "../http";
import type { HttpClient, ResearchSource, FeedKind } from "../types";
import { rss } from "./rss";

// The shared candidate schema has one feed kind. Keep provider IDs distinct even for identical URLs.
function feedItem(kind: FeedKind, item: SourceItem) {
  return SourceItem.parse({ ...item, source: "rss", sourceItemId: kind + ":" + item.sourceItemId });
}

// Checked 2026-12-21 https://docs.x.com/x-api/posts/search-recent-posts
// https://docs.x.com/x-api/users/get-posts and https://docs.x.com/x-api/lists/get-list-posts
const id = z.string().regex(/^\d+$/);
const count = z.int().nonnegative();
const post = z.object({
  id,
  text: z.string().min(1),
  author_id: id,
  created_at: z.iso.datetime(),
  public_metrics: z.object({
    like_count: count,
    retweet_count: count,
    reply_count: count,
    quote_count: count,
    impression_count: count.optional(),
  }),
});
const page = z
  .object({
    data: z.array(post).default([]),
    meta: z.object({ result_count: count, next_token: z.string().min(1).optional() }),
  })
  .refine((p) => p.data.length === p.meta.result_count);
/** Read seven-day matches and public account/list timelines with app-only authorization. */
export function xPosts(http: HttpClient, bearer?: string): ResearchSource {
  function routes({ profile: { sources: s } }: Brand) {
    return [
      ...(s.queries ?? []).map((query) => ({ path: "tweets/search/recent", query })),
      ...(s.xAccountIds ?? []).map((v) => ({
        path: "users/" + id.parse(v) + "/tweets",
        query: "",
      })),
      ...(s.xListIds ?? []).map((v) => ({ path: "lists/" + id.parse(v) + "/tweets", query: "" })),
    ];
  }
  return {
    kind: "x",
    tier: "official",
    isConfigured: (b) => !!bearer && routes(b).length > 0,
    async poll(b, _media, items = []) {
      if (!bearer) return [];

      for (const { path, query } of routes(b)) {
        const params = new URLSearchParams({
          "tweet.fields": "author_id,created_at,public_metrics",
          max_results: "100",
        });
        if (query) params.set("query", query);
        const key = query ? "next_token" : "pagination_token";
        for (let n = 0; n < (b.profile.sources.pagesPerQuery ?? 2); n++) {
          const batch = page.parse(
            await getJson(http, "https://api.x.com/2/" + path + "?" + params.toString(), {
              Authorization: "Bearer " + bearer,
            }),
          );
          for (const p of batch.data) {
            const m = p.public_metrics;
            items.push(
              feedItem("x", {
                source: "rss",
                sourceItemId: p.id,
                title: p.text,
                url: "https://x.com/i/web/status/" + p.id,
                authorId: p.author_id,
                publishedAt: p.created_at,
                stats: {
                  points: m.like_count + m.retweet_count + m.quote_count + m.reply_count,
                  likes: m.like_count,
                  comments: m.reply_count,
                  views: m.impression_count,
                },
              }),
            );
          }
          if (!batch.meta.next_token || params.get(key) === batch.meta.next_token) break;
          params.set(key, batch.meta.next_token);
        }
      }
      return items;
    },
  };
}

// Checked 2026-12-21 https://developers.google.com/custom-search/v1/reference/rest/v1/cse/list
// https://developers.google.com/custom-search/v1/overview (existing customers only).
const search = z
  .object({
    queries: z.object({
      nextPage: z.array(z.object({ startIndex: z.int().positive() })).optional(),
    }),
    searchInformation: z.object({ totalResults: z.string().regex(/^\d+$/) }),
    items: z.array(z.object({ link: z.url(), title: z.string().min(1) })).optional(),
  })
  .refine((p) => p.items !== undefined || p.searchInformation.totalResults === "0");
/** Page an existing operator-authorised Programmable Search engine. */
export function googleSearch(http: HttpClient, key?: string, cx?: string): ResearchSource {
  return {
    kind: "google",
    tier: "official",
    isConfigured: (b) => !!(key && cx && b.profile.sources.queries?.length),
    async poll(b, _media, items = []) {
      if (!key || !cx) return [];

      for (const q of b.profile.sources.queries ?? []) {
        let start = 1;
        for (let n = 0; n < Math.min(10, b.profile.sources.pagesPerQuery ?? 2); n++) {
          const params = new URLSearchParams({ q, cx, start: String(start), num: "10" });
          const batch = search.parse(
            await getJson(
              http,
              "https://customsearch.googleapis.com/customsearch/v1?" + params.toString(),
              {
                "X-Goog-Api-Key": key,
              },
            ),
          );
          for (const hit of batch.items ?? [])
            items.push(
              feedItem("google", {
                source: "rss",
                sourceItemId: hit.link,
                title: hit.title,
                url: hit.link,
                stats: {},
              }),
            );
          const next = batch.queries.nextPage?.[0]?.startIndex;
          if (!next || next <= start || next > 91) break;
          start = next;
        }
      }
      return items;
    },
  };
}

// Checked 2026-12-21 https://support.google.com/trends/answer/3076011?hl=en-IN (RSS export)
// https://support.google.com/googlenews/thread/740233 (public RSS, no documented paging contract)
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
// LinkedIn's author finder is permissioned. Only consume companies' own syndication feeds.
// https://www.rfc-editor.org/rfc/rfc5005#section-3 (optional rel=next)
/** Follow only same-origin feed pages and retain only LinkedIn permalinks for company feeds. */
export function syndicated(
  http: HttpClient,
  kind: "google_news" | "google_trends" | "linkedin",
): ResearchSource {
  function urls({ profile: { sources: s } }: Brand) {
    if (kind === "linkedin") return s.linkedinFeeds ?? [];
    if (kind === "google_trends")
      return s.googleTrendsRegion
        ? ["https://trends.google.com/trending/rss?geo=" + s.googleTrendsRegion]
        : [];
    const base = "https://news.google.com/rss/";
    return [
      ...(s.queries ?? []).map((q) => base + "search?" + new URLSearchParams({ q }).toString()),
      ...(s.googleNewsTopics ?? []).map((t) => base + "topics/" + t),
    ];
  }
  return {
    kind,
    tier: kind === "google_news" ? "licensed" : "official",
    isConfigured: (b) => urls(b).length > 0,
    async poll(b, _media, items = []) {
      for (const url of urls(b)) {
        const host = new URL(url).hostname;
        if (/(^|\.)linkedin\.com$/i.test(host)) throw new SyntaxError("Use the publisher feed");
        const feed = rss(http, b.profile.sources.pagesPerQuery ?? 2);
        const batch = await feed.poll({
          ...b,
          profile: {
            ...b.profile,
            sources: { ...b.profile.sources, rssFeeds: [{ name: kind, url }] },
          },
        });
        for (const item of batch) {
          const link = new URL(item.url);
          if (
            kind === "linkedin" &&
            (link.protocol !== "https:" ||
              !/(^|\.)linkedin\.com$/.test(link.hostname) ||
              !/^\/(posts|pulse|feed\/update)\//.test(link.pathname))
          )
            continue;
          // Trending Now points every row at the feed itself.
          if (kind === "google_trends")
            item.sourceItemId = [item.url, item.title, item.publishedAt].join("|");
          items.push(feedItem(kind, item));
        }
      }
      return items;
    },
  };
}
