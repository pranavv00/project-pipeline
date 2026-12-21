import { SourceItem } from "@studio/core";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { checked } from "../http";
import type { HttpClient, ResearchSource } from "../types";

const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  isArray: (tag) => ["item", "entry", "link"].includes(tag),
});
const text = z.union([z.string(), z.object({ "#text": z.string() }).transform((o) => o["#text"])]);
const link = z.union([
  z.string().transform((href) => ({ href, rel: "alternate" })),
  z
    .object({ "@_href": z.string(), "@_rel": z.string().optional() })
    .transform((o) => ({ href: o["@_href"], rel: o["@_rel"] ?? "alternate" })),
]);
const entry = z.object({
  title: text.optional(),
  link: z.array(link).optional(),
  guid: text.optional(),
  id: text.optional(),
  author: z.union([text, z.object({ name: text }).transform((o) => o.name)]).optional(),
  "dc:creator": text.optional(),
  published: text.optional(),
  pubDate: text.optional(),
  updated: text.optional(),
  summary: text.optional(),
  description: text.optional(),
});
const feed = z.union([
  z
    .object({ rss: z.object({ channel: z.object({ item: z.array(z.unknown()).optional() }) }) })
    .transform((r) => r.rss.channel.item ?? []),
  z
    .object({ feed: z.object({ entry: z.array(z.unknown()).optional() }) })
    .transform((r) => r.feed.entry ?? []),
]);

/** Combine RSS and Atom entries, retaining healthy feeds when another fails. */
export function rss(http: HttpClient, pages = 1): ResearchSource {
  return {
    kind: "rss",
    isConfigured: (b) => b.profile.sources.rssFeeds.length > 0,
    async poll(b) {
      const results = await Promise.allSettled(
        b.profile.sources.rssFeeds.map(async (f) => {
          // https://www.rssboard.org/rss-specification
          // https://www.rfc-editor.org/rfc/rfc4287
          const entries: SourceItem[] = [];
          let current = f.url;
          const seen = new Set<string>();
          for (let n = 0; n < pages && !seen.has(current); n++) {
            seen.add(current);
            const body = checked(await http.get(current));
            if (/<!DOCTYPE/i.test(body)) throw new SyntaxError("Unsupported feed doctype");
            let parsed: unknown;
            try {
              parsed = parser.parse(body, true);
            } catch {
              throw new SyntaxError("Invalid feed");
            }
            entries.push(
              ...feed.parse(parsed).flatMap((raw) => {
                const row = entry.safeParse(raw);
                if (!row.success) return [];
                const e = row.data;
                const href = e.link?.find((l) => l.rel === "alternate")?.href ?? e.guid;
                if (!href || !URL.canParse(href, f.url)) return [];
                const url = new URL(href, f.url);
                if (!["https:", "http:"].includes(url.protocol)) return [];
                const time = Date.parse(e.published ?? e.pubDate ?? e.updated ?? "");
                const item = SourceItem.safeParse({
                  source: "rss",
                  sourceItemId: e.id || e.guid || url.href,
                  url: url.href,
                  title: e.title || e.description,
                  summary: e.summary ?? e.description,
                  author: e.author ?? e["dc:creator"] ?? f.name,
                  publishedAt: Number.isFinite(time) ? new Date(time).toISOString() : undefined,
                });
                return item.success ? [item.data] : [];
              }),
            );
            if (n + 1 >= pages) break;
            const root = z
              .object({
                feed: z.unknown().optional(),
                rss: z.object({ channel: z.unknown() }).optional(),
              })
              .parse(parsed);
            const links = z
              .object({
                link: z.array(link).optional(),
                "atom:link": z.union([link, z.array(link)]).optional(),
              })
              .parse(root.feed ?? root.rss?.channel);
            const next = [links.link, links["atom:link"]]
              .flat()
              .find((l) => l?.rel === "next")?.href;
            if (!next) break;
            const target = new URL(next, current);
            if (target.origin !== new URL(f.url).origin || target.username || target.password)
              break;
            current = target.href;
          }
          return entries;
        }),
      );
      if (results.length && results.every((r) => r.status === "rejected")) throw results[0]!.reason;
      return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    },
  };
}
