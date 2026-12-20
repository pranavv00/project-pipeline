import { SourceItem } from "@studio/core";
import { z } from "zod";
import { getJson } from "../http";
import type { HttpClient, ResearchSource } from "../types";

// https://cloud.google.com/docs/authentication/api-keys-use
// Checked 2026-12-21 https://developers.google.com/youtube/data/determine_quota_cost
const api = "https://www.googleapis.com/youtube/v3/";
const video = z.object({
  id: z.string(),
  snippet: z.object({
    title: z.string(),
    description: z.string(),
    channelId: z.string(),
    channelTitle: z.string(),
    publishedAt: z.string(),
  }),
  statistics: z.object({
    viewCount: z.coerce.number().optional(),
    likeCount: z.coerce.number().optional(),
    commentCount: z.coerce.number().optional(),
  }),
  contentDetails: z.object({ duration: z.string() }),
});
function seconds(duration: string) {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration);
  if (!parts) return undefined;
  return (
    Number(parts[1] ?? 0) * 86400 +
    Number(parts[2] ?? 0) * 3600 +
    Number(parts[3] ?? 0) * 60 +
    Number(parts[4] ?? 0)
  );
}

async function videos(
  http: HttpClient,
  key: string,
  filter: Record<string, string>,
  pages = 1,
  items: SourceItem[] = [],
) {
  // https://developers.google.com/youtube/v3/docs/videos/list
  // https://developers.google.com/youtube/v3/docs/videos
  const params = new URLSearchParams({ part: "snippet,statistics,contentDetails", ...filter });

  for (let i = 0; i < pages; i++) {
    const data = await getJson(http, api + "videos?" + params.toString(), {
      "X-Goog-Api-Key": key,
    });
    const batch = z
      .object({ items: z.array(video), nextPageToken: z.string().optional() })
      .parse(data);
    items.push(
      ...batch.items.map(({ id, snippet, statistics, contentDetails }) =>
        SourceItem.parse({
          source: filter.chart ? "youtube_chart" : "youtube_channel",
          sourceItemId: id,
          url: "https://www.youtube.com/watch?v=" + id,
          title: snippet.title,
          summary: snippet.description,
          author: snippet.channelTitle,
          authorId: snippet.channelId,
          publishedAt: snippet.publishedAt,
          durationSec: seconds(contentDetails.duration),
          stats: {
            views: statistics.viewCount,
            likes: statistics.likeCount,
            comments: statistics.commentCount,
          },
        }),
      ),
    );
    if (!batch.nextPageToken) break;
    params.set("pageToken", batch.nextPageToken);
  }
  return items;
}

/** Read the configured regional chart using the supplied YouTube key. */
export function youtubeChart(http: HttpClient, key = process.env.YOUTUBE_API_KEY): ResearchSource {
  return {
    kind: "youtube_chart",
    isConfigured: (b) => !!key && !!b.profile.sources.youtubeChart,
    async poll(b, _media, items = []) {
      const chart = b.profile.sources.youtubeChart;
      return chart && key
        ? videos(
            http,
            key,
            { chart: "mostPopular", ...chart, maxResults: "50" },
            b.profile.sources.pagesPerQuery ?? 2,
            items,
          )
        : [];
    },
  };
}

// Checked 2026-12-21 https://developers.google.com/youtube/data/reference/rest/v3/search/list
// "short" means under four minutes. Duration can narrow candidates but cannot prove aspect ratio.
const searchPage = z.object({
  items: z.array(z.object({ id: z.object({ videoId: z.string().min(1) }) })),
  nextPageToken: z.string().optional(),
});
/** Combine tracked uploads and short searches, hydrating each distinct ID only once. */
export function youtubeChannels(
  http: HttpClient,
  key = process.env.YOUTUBE_API_KEY,
  searchChannels = true,
): ResearchSource {
  return {
    kind: "youtube_channel",
    isConfigured: (b) =>
      !!key && !!(b.profile.sources.youtubeChannels.length || b.profile.sources.queries?.length),
    async poll(b, _media, items = []) {
      if (!key) return [];
      const headers = { "X-Goog-Api-Key": key };
      const ids = b.profile.sources.youtubeChannels.map((c) => c.channelId);
      const pages = b.profile.sources.pagesPerQuery ?? 2;
      const uploads = new Set<string>();
      for (let i = 0; i < ids.length; i += 50) {
        // https://developers.google.com/youtube/v3/docs/channels/list
        // https://developers.google.com/youtube/v3/docs/channels
        const query = new URLSearchParams({
          part: "contentDetails",
          id: ids.slice(i, i + 50).join(","),
          maxResults: "50",
        });
        const data = await getJson(http, api + "channels?" + query.toString(), headers);
        const channels = z
          .object({
            items: z.array(
              z.object({
                contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }),
              }),
            ),
          })
          .parse(data);
        for (const channel of channels.items) {
          // https://developers.google.com/youtube/v3/docs/playlistItems/list
          // https://developers.google.com/youtube/v3/docs/playlistItems
          const params = new URLSearchParams({
            part: "contentDetails",
            playlistId: channel.contentDetails.relatedPlaylists.uploads,
            maxResults: "50",
          });
          for (let page = 0; page < pages; page++) {
            const result = await getJson(http, api + "playlistItems?" + params.toString(), headers);
            const playlist = z
              .object({
                nextPageToken: z.string().optional(),
                items: z.array(z.object({ contentDetails: z.object({ videoId: z.string() }) })),
              })
              .parse(result);
            for (const item of playlist.items) uploads.add(item.contentDetails.videoId);
            if (!playlist.nextPageToken) break;
            params.set("pageToken", playlist.nextPageToken);
          }
        }
      }
      const all = new Set(uploads);
      const searches: Record<string, string>[] = [
        ...(b.profile.sources.queries ?? []).map((q) => ({ q })),
        ...(searchChannels ? ids.map((channelId) => ({ channelId })) : []),
      ];
      for (const filter of searches) {
        const params = new URLSearchParams({
          part: "snippet",
          type: "video",
          videoDuration: "short",
          order: "date",
          maxResults: "50",
          ...filter,
        });
        for (let page = 0; page < pages; page++) {
          const batch = searchPage.parse(
            await getJson(http, api + "search?" + params.toString(), headers),
          );
          for (const hit of batch.items) all.add(hit.id.videoId);
          if (!batch.nextPageToken) break;
          params.set("pageToken", batch.nextPageToken);
        }
      }
      const sorted = [...all].sort();

      for (let i = 0; i < sorted.length; i += 50) {
        const batch = await videos(http, key, { id: sorted.slice(i, i + 50).join(",") });
        items.push(
          ...batch.filter(
            (i) =>
              uploads.has(i.sourceItemId) ||
              (i.durationSec !== undefined && i.durationSec > 0 && i.durationSec <= 180),
          ),
        );
      }
      return items;
    },
  };
}
