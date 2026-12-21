import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { DAY, ManualClock, MINUTE, createLogger } from "@studio/core";
import {
  DEMO_BRAND_ID,
  ensureAccount,
  getAccount,
  listPublications,
  type Account,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { consent, createPublisher } from "../src";
import { reviewedVideo } from "./reviewed";
import { live } from "../src/live";
import { fixture } from "../src/simulation";

let db: Db, dir: string, size: number, yt: Account, ig: Account;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const client = {
  clientId: "demo",
  clientSecret: "test-secret",
  redirectUri: "https://example.org/return",
};
const access = "ya29." + randomBytes(36).toString("hex");
const refresh = "1//" + randomBytes(36).toString("hex");
const meta = "IGQ" + randomBytes(36).toString("hex");
const master = randomBytes(32).toString("base64");
const scope =
  "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl";
const permissions = "instagram_business_basic,instagram_business_content_publish";
const channels = {
  items: [{ id: "channel", contentDetails: { relatedPlaylists: { uploads: "playlist" } } }],
};
const limit = { data: [{ quota_usage: 2, config: { quota_total: 50, quota_duration: 86400 } }] };
const responses: Response[] = [];
const http = vi.fn<typeof fetch>(() => {
  const response = responses.shift();
  if (!response) throw Object.assign(new Error(access), { cause: { refresh, meta } });
  return Promise.resolve(response);
});
function reply(...values: unknown[]) {
  responses.push(...values.map((v) => (v instanceof Response ? v : Response.json(v))));
}
function studio(previousKeys?: string[]) {
  return createPublisher({
    clock,
    db,
    store: new DiskStore(dir),
    http,
    previousKeys,
    clients: { youtube: client, instagram: client, discovery: client },
  });
}
beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "studio-live-test-"));
  size = await fixture(dir);
  await new DiskStore(dir).put("cover.jpg", Buffer.from([255, 216, 255]));
});
beforeEach(async () => {
  clock.set("2026-12-01T12:00:00Z");
  vi.stubEnv("PUBLISH_MODE", "live");
  vi.stubEnv("VAULT_KEY", master);
  responses.length = 0;
  http.mockClear();
  await db.exec("TRUNCATE accounts, videos, quota_ledger CASCADE");
  yt = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
  ig = await ensureAccount(db, DEMO_BRAND_ID, "instagram", "live");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});
async function connect() {
  const s = studio();
  reply(
    { access_token: access, refresh_token: refresh, scope, expires_in: 3600 },
    channels,
    { data: [{ access_token: meta, permissions }] },
    { access_token: meta, expires_in: 5184000 },
    { user_id: "123" },
  );
  await s.connect!(yt.id, "code", "state", "state");
  await s.connect!(ig.id, "code", "state", "state");
  return s;
}
it("rejects malformed keys at startup, and only exact live can construct real connections", () => {
  for (const value of [undefined, "bad", master + " "]) {
    vi.stubEnv("VAULT_KEY", value);
    expect(() => studio()).toThrow(/VAULT_KEY/);
  }
  vi.stubEnv("PUBLISH_MODE", " live");
  expect(() => studio()).toThrow();
  vi.stubEnv("PUBLISH_MODE", undefined);
  expect(studio().connect).toBeUndefined();
  expect(http).not.toHaveBeenCalled();
});
it("uses least consent scopes, checks state, exchanges codes, encrypts and rotates both providers", async () => {
  for (const provider of ["youtube", "instagram"] as const) {
    const url = new URL(consent(provider, client, "csrf"));
    expect(url.searchParams.get("scope")).toBe(provider === "youtube" ? scope : permissions);
    expect(url.searchParams.get("state")).toBe("csrf");
  }
  await expect(studio().connect!(yt.id, "code", "wrong", "csrf")).rejects.toThrow("auth");
  expect(http).not.toHaveBeenCalled();
  await connect();
  const before = await db.query("SELECT * FROM accounts");
  for (const secret of [access, refresh, meta, master])
    expect(JSON.stringify(before.rows)).not.toContain(secret);
  vi.stubEnv("VAULT_KEY", randomBytes(32).toString("base64"));
  await studio([master]).rotate!(yt.id);
  reply(channels);
  expect((await studio().checkHealth(yt.id)).reason).toBeNull();
  expect((await studio().checkHealth(ig.id)).reason).toBe("transient");
});
it("refreshes Google and Instagram, reads permissions and live quota without leaking credentials", async () => {
  const s = await connect();
  clock.advance(31 * DAY);
  reply(
    { access_token: access, expires_in: 3600 },
    channels,
    { access_token: meta, expires_in: 5184000 },
    limit,
  );
  expect((await s.checkHealth(yt.id)).ageDays).toBe(0);
  expect((await s.checkHealth(ig.id)).remaining).toBe(48);
  expect(http.mock.calls.at(-2)?.[0]).toContain("ig_refresh_token");
  expect((await getAccount(db, ig.id)).token_obtained_at).toEqual(clock.now());
});
it("resumable private upload and thumbnail, signed Reels container, limit, publish and public confirmation", async () => {
  const s = await connect();
  const id = await reviewedVideo(db, clock, size, "live");
  const [youtube, instagram] = await s.schedule(id);
  vi.spyOn(DiskStore.prototype, "signedUrl").mockResolvedValue(
    "https://storage.example/video?sig=stub",
  );
  try {
    const session = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc";
    reply(new Response(null, { headers: { Location: session } }), { id: "post" }, {});
    clock.advance(30 * MINUTE);
    expect(await s.publish(youtube!.idempotency_key)).toBe("processing");
    const init = http.mock.calls.at(-3)!;
    expect(init[0]).toContain("uploadType=resumable");
    expect(JSON.parse(init[1]!.body as string)).toMatchObject({
      status: { privacyStatus: "private" },
    });
    expect(init[1]!.body).not.toContain("publishAt");
    expect(http.mock.calls.at(-2)?.[1]?.method).toBe("PUT");
    expect(http.mock.calls.at(-1)?.[0]).toContain("thumbnails/set");
    clock.set(youtube!.slot_at);
    reply(
      { access_token: access, expires_in: 3600 },
      {
        items: [
          {
            id: "post",
            status: {
              privacyStatus: "private",
              uploadStatus: "processed",
              embeddable: true,
              publicStatsViewable: true,
            },
            snippet: { channelId: "channel", publishedAt: clock.now().toISOString() },
          },
        ],
      },
      { id: "post" },
    );
    expect(await s.publish(youtube!.idempotency_key)).toBe("sent");
    expect(http.mock.calls.at(-1)?.[0]).toContain("videos?part=status");
    expect(http.mock.calls.at(-1)?.[1]?.method).toBe("PUT");
    expect(JSON.parse(http.mock.calls.at(-1)![1]!.body as string)).toEqual({
      id: "post",
      status: { privacyStatus: "public", embeddable: true, publicStatsViewable: true },
    });
    clock.set(new Date(+instagram!.slot_at - 5 * MINUTE));
    reply(
      { access_token: access, expires_in: 3600 },
      {
        items: [
          {
            id: "post",
            status: { privacyStatus: "public", uploadStatus: "processed" },
            snippet: { channelId: "channel", publishedAt: youtube!.slot_at.toISOString() },
          },
        ],
      },
      { id: "container" },
      { status_code: "IN_PROGRESS" },
    );
    await s.tick();
    expect((http.mock.calls.at(-2)?.[1]?.body as URLSearchParams).toString()).toContain(
      "media_type=REELS",
    );
    clock.set(instagram!.slot_at);
    reply({ status_code: "FINISHED" }, limit, { id: "media" });
    expect(await s.publish(instagram!.idempotency_key)).toBe("sent");
    expect(http.mock.calls.at(-2)?.[0]).toContain("content_publishing_limit");
    expect(http.mock.calls.at(-1)?.[0]).toContain("media_publish");
    clock.advance(15 * MINUTE);
    reply({
      id: "media",
      permalink: "https://www.instagram.com/reel/abc",
      timestamp: instagram!.slot_at.toISOString(),
    });
    await s.tick();
    expect((await listPublications(db, id)).map((p) => p.status)).toEqual([
      "confirmed",
      "confirmed",
    ]);
  } finally {
    vi.restoreAllMocks();
  }
});
it("Business Discovery uses a separate Facebook grant and returns only scout fields", async () => {
  const s = await connect();
  reply(
    { access_token: meta },
    { access_token: meta, expires_in: 5184000 },
    {
      business_discovery: {
        media: {
          data: [
            {
              id: "12",
              caption: "Demo",
              timestamp: "2026-12-01T00:00:00Z",
              permalink: "https://www.instagram.com/reel/example",
              like_count: 4,
            },
          ],
        },
      },
    },
  );
  await s.connect!(ig.id, "fb-code", "state", "state", "321");
  const result = await s.discovery(ig.id)("news");
  expect(result[0]).toMatchObject({ source: "instagram", title: "Demo", stats: { likes: 4 } });
  expect(http.mock.calls.at(-1)?.[0]).toContain("graph.facebook.com/v27.0/321");
  expect(JSON.stringify(result)).not.toContain(meta);
});
it("no token in logs, error messages, nested fields or records on transport, API, parsing, refresh and vault failures", async () => {
  const s = await connect();
  const lines: string[] = [];
  const log = createLogger((line) => lines.push(line));
  const failures: unknown[] = [];
  async function capture(work: Promise<unknown>) {
    try {
      await work;
    } catch (error) {
      failures.push(error);
      log.error("failed", { error });
    }
  }
  for (const status of [400, 401, 403, 429, 500, 200]) {
    reply(new Response(JSON.stringify({ error: { message: access, refresh, meta } }), { status }));
    await capture(s.stats(yt.id, "id"));
  }
  await capture(s.stats(ig.id, "id"));
  await capture(s.connect!(yt.id, "code", "state", "state"));
  clock.advance(DAY);
  await capture(s.stats(yt.id, "id"));
  await db.exec("UPDATE accounts SET token_ciphertext = 'damaged'");
  await capture(s.stats(ig.id, "id"));
  expect(failures).toHaveLength(10);
  const output = inspect(
    { failures, lines, accounts: (await db.query("SELECT * FROM accounts")).rows },
    { depth: null, showHidden: true, maxStringLength: null },
  );
  for (const secret of [access, refresh, meta, master]) expect(output).not.toContain(secret);
});

it("checks the channel and resumable session before sending only missing bytes", async () => {
  const s = await connect();
  const [p] = await s.schedule(await reviewedVideo(db, clock, size, "live"));
  clock.advance(30 * MINUTE);
  const session = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=stub";
  reply(
    new Response(null, { headers: { location: session } }),
    new Response(access, { status: 504 }),
    channels,
    { items: [] },
    new Response(null, { status: 308, headers: { Range: "bytes=0-99" } }),
    new Response(null, { status: 503 }),
    channels,
    { items: [] },
    new Response(null, { status: 308, headers: { Range: "bytes=0-199" } }),
    { id: "resumed" },
    {},
  );
  expect(await s.publish(p!.idempotency_key)).toBe("processing");
  expect(http.mock.calls.at(-4)?.[0]).toContain("playlistItems");
  expect(new Headers(http.mock.calls.at(-3)?.[1]?.headers).get("content-range")).toBe(
    "bytes */" + size,
  );
  expect((http.mock.calls.at(-6)?.[1]?.body as Blob).size).toBe(size - 100);
  expect((http.mock.calls.at(-2)?.[1]?.body as Blob).size).toBe(size - 200);
  expect(new Headers(http.mock.calls.at(-2)?.[1]?.headers).get("content-range")).toBe(
    "bytes 200-" + (size - 1) + "/" + size,
  );
  expect(
    http.mock.calls.filter(
      ([url]) => typeof url === "string" && url.includes("uploadType=resumable"),
    ),
  ).toHaveLength(1);
});

it("a live worker cannot send even a read after switching back to dry_run", async () => {
  const s = await connect();
  http.mockClear();
  vi.stubEnv("PUBLISH_MODE", "dry_run");
  await expect(s.stats(ig.id, "media")).rejects.toThrow("paused");
  expect(http).not.toHaveBeenCalled();
});

it("checks the current Instagram window and moves a full one without media_publish", async () => {
  const s = await connect();
  const rows = await s.schedule(await reviewedVideo(db, clock, size, "live"));
  const p = rows.find((row) => row.platform === "instagram")!;
  clock.set(p.slot_at);
  const url = vi
    .spyOn(DiskStore.prototype, "signedUrl")
    .mockResolvedValue("https://example.org/signed");
  try {
    reply(
      { id: "container" },
      { status_code: "FINISHED" },
      { data: [{ quota_usage: 7, config: { quota_total: 7, quota_duration: 86400 } }] },
    );
    expect(await s.publish(p.idempotency_key)).toBe("moved");
    expect(http.mock.calls.at(-1)?.[0]).toContain("content_publishing_limit");
    expect(
      http.mock.calls.some(([u]) => typeof u === "string" && u.includes("media_publish")),
    ).toBe(false);
  } finally {
    url.mockRestore();
  }
});

it("refuses direct live construction with a dry context on a live host", () => {
  expect(() =>
    live(
      {
        db,
        clock,
        mode: "dry_run",
        store: new DiskStore(dir),
        project: "test",
        posts: 50,
        uploads: 100,
        units: 10000,
      },
      http,
      {},
    ),
  ).toThrow("Live publishing disabled");
});

it("requires reconnect for an existing grant without the visibility scope", async () => {
  const s = await connect();
  await db.query("UPDATE accounts SET scopes=$2 WHERE id=$1", [
    yt.id,
    scope.split(" ").slice(0, 2),
  ]);
  expect((await s.checkHealth(yt.id)).reason).toBe("permissions");
  const account = await getAccount(db, yt.id);
  expect(account.status).toBe("paused");
  expect(account.status_reason).toMatch(/reconnect.*force-ssl/i);
});

it("keeps the account connected across transport, refresh and malformed health responses", async () => {
  const s = await connect();
  expect((await s.checkHealth(yt.id)).reason).toBe("transient");
  reply({}, new Response(null, { status: 503 }));
  expect((await s.checkHealth(yt.id)).reason).toBe("transient");
  clock.advance(DAY);
  expect((await s.checkHealth(yt.id)).reason).toBe("transient");
  expect((await getAccount(db, yt.id)).status).toBe("active");
  reply(Response.json({ error: "invalid_grant" }, { status: 400 }));
  expect((await s.checkHealth(yt.id)).reason).toBe("expired");
  expect((await getAccount(db, yt.id)).status).toBe("paused");
});

it("reports a definite metadata refusal without leaking the response", async () => {
  const s = await connect();
  const [p] = await s.schedule(await reviewedVideo(db, clock, size, "live"));
  clock.advance(30 * MINUTE);
  reply(
    Response.json(
      { error: { errors: [{ reason: "invalidTitle" }], message: access } },
      { status: 400 },
    ),
  );
  expect(await s.publish(p!.idempotency_key)).toBe("held");
  expect((await listPublications(db))[0]?.status_reason).toBe("refused");
  const alert = await db.query<{ message: string }>(
    "SELECT message FROM alerts WHERE video_id=$1",
    [p!.video_id],
  );
  expect(alert.rows[0]?.message).toContain("HTTP 400 invalidTitle");
  expect(alert.rows[0]?.message).not.toContain(access);
});

it("uses the previous vault key for the worker's actual upload and discovery reader", async () => {
  const initial = await connect();
  reply({ access_token: meta }, { access_token: meta, expires_in: 5184000 });
  await initial.connect!(ig.id, "code", "state", "state", "321");
  vi.stubEnv("VAULT_KEY", randomBytes(32).toString("base64"));
  const worker = studio([master]);
  const get = worker.graphReader!(ig.id);
  reply({
    id: "321",
    paging: { next: "https://example.org/?access_token=" + meta, cursors: { after: "cursor" } },
  });
  const page = await get("", { fields: "id" });
  expect(page.body).not.toContain(meta);
  expect(page.body).toContain("cursor");
  reply(Response.json({ error: { code: 190, message: meta } }, { status: 400 }));
  const rejected = await get("", { fields: "id" });
  expect(rejected.status).toBe(400);
  expect(JSON.parse(rejected.body)).toEqual({ error: { code: 190 } });
  await expect(get("me/accounts", {})).rejects.toThrow("Invalid discovery edge");
  const [youtube] = await worker.schedule(await reviewedVideo(db, clock, size, "live"));
  const session = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc";
  reply(new Response(null, { headers: { Location: session } }), { id: "post" }, {});
  clock.advance(30 * MINUTE);
  expect(await worker.tickOne(youtube!.idempotency_key)).toBe("processing");
  const upload = http.mock.calls.find(([url]) => url === session);
  expect(new Headers(upload?.[1]?.headers).get("authorization")).toBe("Bearer " + access);
});

it("stops a YouTube resumable upload when stalled or past its file-sized deadline", async () => {
  const s = await connect();
  const [p] = await s.schedule(await reviewedVideo(db, clock, size, "live"));
  clock.advance(30 * MINUTE);
  const session = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=stall";
  reply(
    new Response(null, { headers: { location: session } }),
    new Response(null, { status: 308, headers: { Range: "bytes=0-10" } }),
    new Response(null, { status: 308, headers: { Range: "bytes=0-10" } }),
    new Response(null, { status: 308, headers: { Range: "bytes=0-10" } }),
    new Response(null, { status: 308, headers: { Range: "bytes=0-10" } }),
    channels,
    { items: [] },
  );
  expect(await s.publish(p!.idempotency_key)).toBe("held");
  expect((await listPublications(db))[0]?.status_reason).toBe("unknown");

  const [p2] = await s.schedule(await reviewedVideo(db, clock, size, "live"));
  clock.set(new Date(+p2!.slot_at - 30 * MINUTE));
  const session2 = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=deadline";
  let puts = 0;
  http.mockImplementationOnce(() =>
    Promise.resolve(Response.json({ access_token: access, expires_in: 3600 })),
  );
  http.mockImplementationOnce(() =>
    Promise.resolve(new Response(null, { headers: { location: session2 } })),
  );
  http.mockImplementationOnce(() => {
    puts++;
    // Advance clock past the base 10-minute + file-size upload deadline.
    clock.advance(11 * MINUTE + Math.ceil(size / (256 * 1024)) * 1000);
    return Promise.resolve(new Response(null, { status: 308, headers: { Range: "bytes=0-10" } }));
  });
  http.mockImplementationOnce(() => Promise.resolve(Response.json(channels)));
  http.mockImplementationOnce(() => Promise.resolve(Response.json({ items: [] })));
  expect(await s.publish(p2!.idempotency_key)).toBe("held");
  expect(puts).toBe(1);
  expect(
    (await listPublications(db)).find((r) => r.idempotency_key === p2!.idempotency_key)
      ?.status_reason,
  ).toBe("unknown");
});
