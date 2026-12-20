import { SourceItem } from "@studio/core";
import { z } from "zod";
import { getJson } from "../http";
import type { HttpClient, ResearchSource } from "../types";

// https://cloud.google.com/docs/authentication/api-keys-use
// https://developers.google.com/youtube/v3/determine_quota_cost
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

async function videos(http: HttpClient, key: string, filter: Record<string, string>) {
  // https://developers.google.com/youtube/v3/docs/videos/list
  // https://developers.google.com/youtube/v3/docs/videos
  const params = new URLSearchParams({ part: "snippet,statistics,contentDetails", ...filter });
  const data = await getJson(http, api + "videos?" + params.toString(), { "X-Goog-Api-Key": key });
  return z
    .object({ items: z.array(video) })
    .parse(data)
    .items.map(({ id, snippet, statistics, contentDetails }) =>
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
    );
}

/** Read the configured regional chart using the supplied YouTube key. */
export function youtubeChart(http: HttpClient, key = process.env.YOUTUBE_API_KEY): ResearchSource {
  return {
    kind: "youtube_chart",
    isConfigured: (b) => !!key && !!b.profile.sources.youtubeChart,
    async poll(b) {
      const chart = b.profile.sources.youtubeChart;
      return chart && key
        ? videos(http, key, { chart: "mostPopular", ...chart, maxResults: "50" })
        : [];
    },
  };
}

/** Read tracked uploads in batches of up to 50 IDs without search calls. */
export function youtubeChannels(
  http: HttpClient,
  key = process.env.YOUTUBE_API_KEY,
): ResearchSource {
  return {
    kind: "youtube_channel",
    isConfigured: (b) => !!key && b.profile.sources.youtubeChannels.length > 0,
    async poll(b) {
      if (!key) return [];
      const headers = { "X-Goog-Api-Key": key };
      const ids = b.profile.sources.youtubeChannels.map((c) => c.channelId);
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
        await Promise.all(
          channels.items.map(async (channel) => {
            // https://developers.google.com/youtube/v3/docs/playlistItems/list
            // https://developers.google.com/youtube/v3/docs/playlistItems
            const params = new URLSearchParams({
              part: "contentDetails",
              playlistId: channel.contentDetails.relatedPlaylists.uploads,
              maxResults: "50",
            });
            const result = await getJson(http, api + "playlistItems?" + params.toString(), headers);
            const playlist = z
              .object({
                items: z.array(z.object({ contentDetails: z.object({ videoId: z.string() }) })),
              })
              .parse(result);
            for (const item of playlist.items) uploads.add(item.contentDetails.videoId);
          }),
        );
      }
      const sorted = [...uploads].sort();
      const items: SourceItem[] = [];
      for (let i = 0; i < sorted.length; i += 50)
        items.push(...(await videos(http, key, { id: sorted.slice(i, i + 50).join(",") })));
      return items;
    },
  };
}
