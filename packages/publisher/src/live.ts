import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { DAY, MINUTE, SourceItem } from "@studio/core";
import { getAccount, quotaUsed, recordSpend, type Account } from "@studio/db";
import { z } from "zod";
import { budget, costs, normalUnits } from "./budget";
import { Fault, marker, type Context, type YouTube, type Instagram } from "./contracts";
import { read, remoteId, idBody, type Http } from "./http";
import { graph, scopes, vault, type Clients } from "./vault";

const api = "https://www.googleapis.com/youtube/v3/";
const upload = "https://www.googleapis.com/upload/youtube/v3/";

const metrics = z.object({
  view_count: z.number().optional(),
  like_count: z.number().optional(),
  comments_count: z.number().optional(),
});
const common = z.object({
  id: remoteId,
  caption: z.string().optional(),
  timestamp: z.string(),
  permalink: z.url(),
});
const videos = z.object({
  items: z.array(
    z.object({
      id: remoteId,
      status: z.object({
        privacyStatus: z.string(),
        uploadStatus: z.string(),
        license: z.string().optional(),
        embeddable: z.boolean().optional(),
        publicStatsViewable: z.boolean().optional(),
      }),
      snippet: z.object({
        publishedAt: z.string(),
        channelId: remoteId,
        categoryId: z.string().optional(),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        defaultLanguage: z.string().optional(),
        defaultAudioLanguage: z.string().optional(),
      }),
      statistics: z
        .object({
          viewCount: z.coerce.number().optional(),
          likeCount: z.coerce.number().optional(),
          commentCount: z.coerce.number().optional(),
        })
        .optional(),
    }),
  ),
});

async function health(c: Context, a: Account, remaining: number, limit: number) {
  const fresh = await getAccount(c.db, a.id);
  return {
    valid: !!fresh.token_expires_at && fresh.token_expires_at > c.clock.now(),
    ageDays: fresh.token_obtained_at ? (+c.clock.now() - +fresh.token_obtained_at) / DAY : Infinity,
    permissions: scopes[a.platform].every((s) => fresh.scopes.includes(s)),
    remaining,
    limit,
  };
}

/** Only the package composition root can construct live adapters. */
export function live(
  c: Context,
  transport: Http,
  clients: Clients,
  previous?: string[],
  activeKey?: string,
) {
  // Recheck before every request so an already bound worker stops on a mode change.
  function assertLive() {
    if (process.env.PUBLISH_MODE !== "live") throw new Fault("paused");
  }
  if (c.mode !== "live") throw new Error("Live publishing disabled");
  assertLive();
  const http: Http = (input, init) => {
    assertLive();
    return transport(input, init);
  };
  const { authorized, connect, rotate, graphReader } = vault(c, http, clients, previous, activeKey);

  async function yt(a: Account, kind: keyof typeof costs, url: string, init?: RequestInit) {
    await recordSpend(c.db, budget(c, a), kind, randomUUID(), costs[kind], c.clock.now());
    return authorized(a, url, init);
  }
  // https://developers.google.com/youtube/v3/docs/channels/list
  async function channel(a: Account) {
    const response = await yt(a, "channels.list", api + "channels?mine=true&part=contentDetails");
    const result = await read(
      response,
      z.object({
        items: z.array(
          z.object({
            id: remoteId,
            contentDetails: z.object({ relatedPlaylists: z.object({ uploads: remoteId }) }),
          }),
        ),
      }),
    );
    const own = result.items.find((item) => item.id === a.external_id);
    if (!own) throw new Fault("auth", "Channel access lost");
    return own.contentDetails.relatedPlaylists.uploads;
  }
  // https://developers.google.com/youtube/v3/docs/videos/list
  async function video(a: Account, id: string) {
    const response = await yt(
      a,
      "videos.list",
      api + "videos?part=status,snippet,statistics&id=" + encodeURIComponent(id),
    );
    return (await read(response, videos)).items.find(
      (v) => v.id === id && v.snippet.channelId === a.external_id,
    );
  }
  // https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set
  async function setCover(a: Account, id: string, bytes: Buffer, guard: () => Promise<void>) {
    const type = bytes[0] === 137 ? "image/png" : "image/jpeg";
    await guard();
    await yt(
      a,
      "thumbnails.set",
      upload + "thumbnails/set?uploadType=media&videoId=" + encodeURIComponent(id),
      { method: "POST", body: new Blob([new Uint8Array(bytes)], { type }) },
    );
  }
  const youtube: YouTube = {
    async upload(j) {
      // https://developers.google.com/youtube/v3/docs/videos/insert
      // https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
      const body = await openAsBlob(j.file, { type: "video/mp4" });
      const response = await yt(
        j.account,
        "videos.insert",
        upload + "videos?uploadType=resumable&part=snippet,status",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Upload-Content-Type": "video/mp4",
            "X-Upload-Content-Length": String(body.size),
          },
          body: JSON.stringify({
            snippet: { title: j.data.title, description: j.data.description, tags: j.data.tags },
            status: { privacyStatus: "private" },
          }),
        },
      );
      const location = response.headers.get("location");
      // Never forward OAuth headers to a server selected by an arbitrary redirect.
      if (!location || !location.startsWith(upload + "videos?")) throw new Fault("unknown");
      // Continue only this session. Cap requests and enforce a deadline that grows with
      // file size so neither a stalled nor a trickling server can hold a worker forever.
      const maxRequests = Math.min(256, Math.max(32, Math.ceil(body.size / (16 * 1024 * 1024))));
      const deadline = +c.clock.now() + 10 * MINUTE + Math.ceil(body.size / (256 * 1024)) * 1000;
      let offset = 0;
      let stalls = 0;
      let requests = 0;
      const nextPut = () => {
        if (requests >= maxRequests || +c.clock.now() >= deadline) throw new Fault("unknown");
        requests++;
      };
      while (offset < body.size) {
        await j.guard();
        nextPut();
        let status: Response;
        try {
          status = await authorized(j.account, location, {
            method: "PUT",
            headers: offset
              ? { "Content-Range": "bytes " + offset + "-" + (body.size - 1) + "/" + body.size }
              : {},
            body: body.slice(offset, body.size, "video/mp4"),
          });
        } catch (error) {
          if (!(error instanceof Fault) || error.kind !== "unknown") throw error;
          const existing = await youtube.find(j.account, j.publication.idempotency_key);
          if (existing) return existing;
          nextPut();
          status = await authorized(j.account, location, {
            method: "PUT",
            headers: { "Content-Range": "bytes */" + body.size, "Content-Length": "0" },
          });
        }
        if (status.status !== 308) return (await read(status, idBody)).id;
        const range = status.headers.get("range");
        const match = range?.match(/^bytes=0-(\d+)$/);
        if (range !== null && !match) throw new Fault("unknown");
        const next = match ? Number(match[1]) + 1 : 0;
        if (next < offset || next >= body.size) throw new Fault("unknown");
        stalls = next === offset ? stalls + 1 : 0;
        if (stalls > 2) throw new Fault("unknown");
        offset = next;
        const retry = status.headers.get("retry-after");
        if (retry) {
          const ms = /^\d+$/.test(retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - +c.clock.now();
          if (!Number.isFinite(ms) || ms > 600_000 || +c.clock.now() + Math.max(0, ms) > deadline)
            throw new Fault("unknown");
          if (ms > 0) await delay(ms);
        }
      }
      throw new Fault("unknown");
    },
    // https://developers.google.com/youtube/data/reference/rest/v3/videos/update
    // Omitted embedding and statistics flags reset to false on a status PUT.
    async makePublic(j, id) {
      const current = await video(j.account, id);
      if (!current) throw new Fault("unknown");
      if (current.status.privacyStatus === "public") return;
      const { license, embeddable, publicStatsViewable } = current.status;
      await j.guard();
      const response = await yt(j.account, "videos.update", api + "videos?part=status", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          status: { privacyStatus: "public", license, embeddable, publicStatsViewable },
        }),
      });
      if ((await read(response, idBody)).id !== id) throw new Fault("unknown");
    },
    async thumbnail(j, id) {
      // https://developers.google.com/youtube/v3/docs/thumbnails/set
      return setCover(j.account, id, j.cover, j.guard);
    },
    // https://developers.google.com/youtube/data/reference/rest/v3/videos/update
    // Read-modify-write only snippet. Omitted fields can be cleared by PUT.
    // YouTube blocks title edits during its own Title Test & Compare.
    async change(a, id, kind, value, guard) {
      const v = await video(a, id);
      if (v?.status.privacyStatus !== "public" || v.status.uploadStatus !== "processed")
        throw new Fault("state");
      if (kind === "cover") return setCover(a, id, await c.store.get(value), guard);
      const { categoryId, description, tags, defaultLanguage, defaultAudioLanguage } = v.snippet;
      if (!categoryId) throw new Fault("unknown");
      await guard();
      const response = await yt(a, "videos.update", api + "videos?part=snippet", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          snippet: {
            title: value,
            categoryId,
            description,
            tags,
            defaultLanguage,
            defaultAudioLanguage,
          },
        }),
      });
      if ((await read(response, idBody)).id !== id) throw new Fault("unknown");
    },
    async find(a, key) {
      // https://developers.google.com/youtube/v3/docs/playlistItems/list
      const playlist = await channel(a);
      let token = "";
      for (let page = 0; page < 100; page++) {
        const response = await yt(
          a,
          "playlistItems.list",
          api +
            "playlistItems?part=snippet&maxResults=50&playlistId=" +
            playlist +
            (token ? "&pageToken=" + encodeURIComponent(token) : ""),
        );
        const items = await read(
          response,
          z.object({
            nextPageToken: z.string().min(1).optional(),
            items: z.array(
              z.object({
                snippet: z.object({
                  description: z.string(),
                  resourceId: z.object({ videoId: remoteId }),
                }),
              }),
            ),
          }),
        );
        const found = items.items.find((item) => item.snippet.description.endsWith(marker(key)))
          ?.snippet.resourceId.videoId;
        if (found || !items.nextPageToken) return found;
        token = items.nextPageToken;
      }
      throw new Fault("unknown");
    },
    async confirm(a, id) {
      const v = await video(a, id);
      if (v?.status.privacyStatus === "public" && v.status.uploadStatus === "processed")
        return new Date(v.snippet.publishedAt);
    },
    async stats(a, id) {
      const data = (await video(a, id))?.statistics;
      return { views: data?.viewCount, likes: data?.likeCount, comments: data?.commentCount };
    },
    async health(a) {
      await channel(a);
      const spent = await quotaUsed(c.db, budget(c, a), c.clock.now());
      return health(
        c,
        a,
        Math.min(c.uploads - spent.uploads, Math.floor((c.units - spent.units) / normalUnits)),
        c.uploads,
      );
    },
  };

  // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/
  async function limits(a: Account) {
    const response = await authorized(
      a,
      graph + a.external_id + "/content_publishing_limit?fields=quota_usage,config",
    );
    const { data } = await read(
      response,
      z.object({
        data: z
          .array(
            z.object({
              quota_usage: z.int().nonnegative(),
              config: z.object({
                quota_total: z.int().positive(),
                quota_duration: z.literal(86400),
              }),
            }),
          )
          .length(1),
      }),
    );
    const limit = data[0]!.config.quota_total;
    return { limit, remaining: limit - data[0]!.quota_usage };
  }
  async function signed(key: string) {
    const url = await c.store.signedUrl(key, 3600);
    if (new URL(url).protocol !== "https:") throw new Fault("preflight");
    return url;
  }
  const instagram: Instagram = {
    async create(j) {
      // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
      const body = new URLSearchParams({
        media_type: "REELS",
        video_url: await signed(j.media.storageKey),
        cover_url: await signed(j.data.thumbnailKey),
        caption: j.data.caption,
      });
      await j.guard();
      return (
        await read(
          await authorized(j.account, graph + j.account.external_id + "/media", {
            method: "POST",
            body,
          }),
          idBody,
        )
      ).id;
    },
    async ready(a, id) {
      // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container
      const response = await authorized(a, graph + encodeURIComponent(id) + "?fields=status_code");
      const { status_code } = await read(response, z.object({ status_code: z.string() }));
      if (status_code === "IN_PROGRESS") return false;
      if (status_code === "PUBLISHED") throw new Fault("unknown");
      if (status_code !== "FINISHED") throw new Fault("processing");
      return true;
    },
    async publish(j, id) {
      // https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing
      if ((await limits(j.account)).remaining <= 0) throw new Fault("quota");
      await j.guard();
      const response = await authorized(
        j.account,
        graph + j.account.external_id + "/media_publish",
        { method: "POST", body: new URLSearchParams({ creation_id: id }) },
      );
      return (await read(response, idBody)).id;
    },
    async find(a, key) {
      // https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started/
      // https://developers.facebook.com/docs/graph-api/results/
      // Rebuild the URL from the cursor, never forward authorization to paging.next.
      let after = "";
      for (let page = 0; page < 100; page++) {
        const response = await authorized(
          a,
          graph +
            a.external_id +
            "/media?fields=id,caption" +
            (after ? "&after=" + encodeURIComponent(after) : ""),
        );
        const items = await read(
          response,
          z.object({
            paging: z
              .object({
                next: z.string().optional(),
                cursors: z.object({ after: z.string().optional() }).optional(),
              })
              .optional(),
            data: z.array(idBody.extend({ caption: z.string().optional() })),
          }),
        );
        const found = items.data.find((item) => item.caption?.endsWith(marker(key)))?.id;
        if (found || !items.paging?.next) return found;
        if (!items.paging.cursors?.after) throw new Fault("unknown");
        after = items.paging.cursors.after;
      }
      throw new Fault("unknown");
    },
    async confirm(a, id) {
      // https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/
      const response = await authorized(
        a,
        graph + encodeURIComponent(id) + "?fields=id,permalink,timestamp",
      );
      const item = await read(response, common);
      if (item.id === id && item.permalink) return new Date(item.timestamp);
    },
    async stats(a, id) {
      // https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/
      const response = await authorized(
        a,
        graph + encodeURIComponent(id) + "?fields=comments_count,like_count,view_count",
      );
      const result = await read(response, metrics);
      return {
        views: result.view_count,
        likes: result.like_count,
        comments: result.comments_count,
      };
    },
    async health(a) {
      const { remaining, limit } = await limits(a);
      return health(c, a, remaining, limit);
    },
    async discover(a, user) {
      // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/
      if (!/^[\w.]+$/.test(user)) throw new Fault("auth");
      const fields =
        "business_discovery.username(" +
        user +
        "){media{id,caption,permalink,timestamp,comments_count,like_count,view_count}}";
      const response = await authorized(a, "?fields=" + encodeURIComponent(fields), {}, true);
      const result = await read(
        response,
        z.object({
          business_discovery: z.object({
            media: z.object({ data: z.array(common.extend(metrics.shape)) }),
          }),
        }),
      );
      try {
        return result.business_discovery.media.data.map((post) =>
          SourceItem.parse({
            source: "instagram",
            sourceItemId: post.id,
            url: post.permalink,
            title: post.caption || user,
            authorId: user,
            author: user,
            publishedAt: new Date(post.timestamp).toISOString(),
            stats: {
              views: post.view_count,
              likes: post.like_count,
              comments: post.comments_count,
            },
          }),
        );
      } catch {
        throw new Fault("unknown");
      }
    },
  };
  return { youtube, instagram, connect, rotate, graphReader };
}
