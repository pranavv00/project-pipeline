import { z } from "zod";
import { checkedJson } from "../http";
import { Unconfigured, requestWithin, reserveTag, type Ledger } from "../quota";
import type { Brand } from "@studio/db";

import { SourceItem } from "@studio/core";
import type { HttpResponse, InstagramDiscovery, ResearchSource } from "../types";

// https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery/
// Only the publisher resolves media fields and holds the account token.
/** Map tracked posts through the publisher’s discovery function without accessing tokens. */
export function instagram(discover?: InstagramDiscovery): ResearchSource {
  return {
    kind: "instagram",
    isConfigured: (b) => !!discover && b.profile.sources.instagramAccounts.length > 0,
    async poll(b) {
      if (!discover) return [];
      const posts = await Promise.all(
        b.profile.sources.instagramAccounts.map(async (username) =>
          (await discover(username)).map((item) =>
            SourceItem.parse({
              ...item,
              source: "instagram",
              author: item.author ?? username,
              authorId: item.authorId ?? username,
            }),
          ),
        ),
      );
      return posts.flat();
    },
  };
}

// 2026-12-21 https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-hashtag/recent-media/
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-hashtag/top-media/
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/
// https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
export interface GraphReader {
  node: string;
  bucket?: string;
  get(path: string, params: Record<string, string>): Promise<HttpResponse>;
}
const id = z.string().regex(/^\d+$/);
const pageSchema = z.object({
  data: z.array(
    z.object({
      id,
      caption: z.string().optional(),
      permalink: z.url(),
      timestamp: z.union([z.string(), z.number()]),
      media_type: z.enum(["VIDEO", "IMAGE", "CAROUSEL_ALBUM"]),
      media_url: z.url().optional(),
      view_count: z.int().nonnegative().optional(),
      like_count: z.int().nonnegative().optional(),
      comments_count: z.int().nonnegative().optional(),
    }),
  ),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
});
const discovery = z.object({ business_discovery: z.object({ id, media: pageSchema }) });
const fields = "id,caption,permalink,timestamp,media_type,like_count,comments_count";

/** Fetch bounded Graph pages. Never follow a provider-supplied URL carrying an access token. */
export function graphInstagram(
  ledger: Ledger,
  connect: (brand: Brand) => Promise<GraphReader | undefined>,
): ResearchSource {
  return {
    kind: "instagram",
    tier: "official",
    timeoutMs: 180000,
    isConfigured: (b) =>
      !!(
        b.profile.sources.instagramAccounts.length ||
        b.profile.sources.instagramHashtags?.length ||
        b.profile.sources.watchMediaIds?.length
      ),
    async poll(b, media, items = []) {
      const reader = await connect(b);
      if (!reader) throw new Unconfigured();
      const node = id.parse(reader.node);
      const s = b.profile.sources;

      const get = async (path: string, params: Record<string, string>) =>
        checkedJson(
          await requestWithin(ledger, "ig:" + (reader.bucket ?? node), 4800, () =>
            reader.get(path, params),
          ),
        );
      async function pages(path: string, username?: string) {
        let after: string | undefined;
        const own = path === node + "/media";
        for (let n = 0; n < (s.pagesPerQuery ?? 2); n++) {
          let page: z.infer<typeof pageSchema>;
          let authorId = own ? node : undefined;
          if (username) {
            const cursor = after
              ? ".after(" +
                z
                  .string()
                  .regex(/^[a-zA-Z0-9_=+/-]+$/)
                  .parse(after) +
                ")"
              : "";
            const result = discovery.parse(
              await get(path, {
                fields:
                  "business_discovery.username(" +
                  username +
                  "){id,media.limit(50)" +
                  cursor +
                  "{" +
                  fields +
                  ",view_count" +
                  "}}",
              }),
            );
            page = result.business_discovery.media;
            authorId = result.business_discovery.id;
          } else {
            page = pageSchema.parse(
              await get(path, {
                fields: fields + (own ? ",media_url" : ""),
                limit: "50",
                ...(!own ? { user_id: node } : {}),
                ...(after ? { after } : {}),
              }),
            );
          }
          for (const post of page.data) {
            const time = String(post.timestamp);
            const item = SourceItem.parse({
              source: "instagram",
              sourceItemId: post.id,
              url: post.permalink,
              // Cleared clips are structural references. Their captions can duplicate narration.
              title: s.watchMediaIds?.includes(post.id)
                ? "Instagram format " + post.id
                : post.caption || "Instagram " + post.media_type,
              author: username,
              authorId,
              publishedAt: new Date(/^\d+$/.test(time) ? Number(time) * 1000 : time).toISOString(),
              stats: {
                views: post.view_count,
                points:
                  post.like_count === undefined && post.comments_count === undefined
                    ? undefined
                    : (post.like_count ?? 0) + (post.comments_count ?? 0),
                likes: post.like_count,
                comments: post.comments_count,
              },
            });
            items.push(item);
            if (
              own &&
              post.media_type === "VIDEO" &&
              post.media_url &&
              s.watchMediaIds?.includes(post.id)
            )
              media?.set(post.id, post.media_url);
          }
          // Meta explicitly allows identical after cursors on successive hashtag pages.
          // Expanded Business Discovery omits paging.next even when there is another page.
          const next = page.paging?.cursors?.after;
          if (!next || !page.data.length || (username ? next === after : !page.paging?.next)) break;
          after = next;
        }
      }
      for (const username of s.instagramAccounts)
        await pages(
          node,
          z
            .string()
            .regex(/^[a-z0-9_.]+$/i)
            .parse(username),
        );
      for (const tag of new Set(s.instagramHashtags?.map((t) => t.toLowerCase()))) {
        if (!(await reserveTag(ledger, node, tag))) continue;
        const result = z
          .object({ data: z.array(z.object({ id })) })
          .parse(await get("ig_hashtag_search", { user_id: node, q: tag }));
        const hashtag = result.data[0];
        if (!hashtag) continue;
        for (const edge of ["top_media", "recent_media"]) await pages(hashtag.id + "/" + edge);
      }
      if (s.watchMediaIds?.length) await pages(node + "/media");
      return items;
    },
  };
}
