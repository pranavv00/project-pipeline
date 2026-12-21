// The whole connect round trip against a stubbed provider: start, callback, refusals, no leaks.
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ManualClock, MINUTE, type BrandId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  getAccount,
  getBrand,
  readChannels,
  type Account,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { createPublisher } from "@studio/publisher";
import { DiskStore } from "@studio/storage";
import {
  handleCallback,
  handleStart,
  oauthMessage,
  oauthReadiness,
  SESSION_COOKIE,
  type OAuthDeps,
} from "../src/oauth";

const clock = new ManualClock("2026-12-21T06:00:00Z");
const access = "ya29." + randomBytes(24).toString("hex");
const refresh = "1//" + randomBytes(24).toString("hex");
const meta = "IGQ" + randomBytes(24).toString("hex");
const secret = "client-secret-" + randomBytes(8).toString("hex");
const vaultKey = randomBytes(32).toString("base64");
const scope =
  "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
const base = "http://127.0.0.1:3100";
const env = {
  PUBLISH_MODE: "live",
  VAULT_KEY: vaultKey,
  GOOGLE_OAUTH_CLIENT_ID: "yt-client",
  GOOGLE_OAUTH_CLIENT_SECRET: secret,
  GOOGLE_OAUTH_REDIRECT_URI: base + "/oauth/callback",
  META_APP_ID: "ig-client",
  META_APP_SECRET: secret,
  META_REDIRECT_URI: base + "/oauth/callback",
};
let db: Db, dir: string, second: BrandId;
const replies: Response[] = [];
const http = vi.fn<typeof fetch>(() => {
  const next = replies.shift();
  return next ? Promise.resolve(next) : Promise.reject(new Error("unexpected call " + access));
});
const logs = ["log", "info", "warn", "error", "debug"] as const;
function deps(overrides: Partial<OAuthDeps> = {}): OAuthDeps {
  return {
    db,
    clock,
    mode: "live",
    env,
    http,
    connector: (clients, wrapped) =>
      createPublisher({ db, clock, store: new DiskStore(dir), clients, http: wrapped }),
    ...overrides,
  };
}
function youtubeGrant(channel = "UCchannel") {
  replies.push(
    Response.json({ access_token: access, refresh_token: refresh, scope, expires_in: 3600 }),
    Response.json({ items: [{ id: channel }] }),
  );
}
async function start(brand: BrandId, platform: string, session?: string) {
  const form = new FormData();
  form.set("brand", brand);
  form.set("platform", platform);
  const headers: Record<string, string> = { origin: base, host: "127.0.0.1:3100" };
  if (session) headers.cookie = `${SESSION_COOKIE}=${session}`;
  const response = await handleStart(
    new Request(base + "/oauth/start", { method: "POST", body: form, headers }),
    deps(),
  );
  const location = response.headers.get("location")!;
  const cookie = /studio-session=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];
  return { response, location, cookie, state: new URL(location, base).searchParams.get("state") };
}
async function callback(query: Record<string, string>, session?: string, d = deps()) {
  const response = await handleCallback(
    new Request(base + "/oauth/callback?" + new URLSearchParams(query).toString(), {
      method: "POST",
      headers: {
        origin: base,
        host: "127.0.0.1:3100",
        ...(session ? { cookie: `${SESSION_COOKIE}=${session}` } : {}),
      },
    }),
    d,
  );
  const location = new URL(response.headers.get("location")!, base);
  return { response, location, result: location.searchParams.get("result") };
}
function expectNoSecrets(...values: unknown[]) {
  const text = JSON.stringify(values);
  for (const s of [access, refresh, meta, secret, vaultKey]) expect(text).not.toContain(s);
}

beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "studio-oauth-test-"));
  second = (
    await db.query<{ id: BrandId }>(
      `INSERT INTO brands(slug,name,language,profile)
       SELECT 'second','Second Brand',language,profile FROM brands WHERE id=$1 RETURNING id`,
      [DEMO_BRAND_ID],
    )
  ).rows[0]!.id;
});
beforeEach(async () => {
  clock.set("2026-12-21T06:00:00Z");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  for (const name of logs) vi.spyOn(console, name);
  replies.length = 0;
  http.mockClear();
  await db.exec("TRUNCATE accounts, quota_ledger CASCADE");
});
afterEach(() => {
  // Nothing in the round trip may write to the console, so nothing can leak there.
  for (const name of logs) expect(vi.mocked(console)[name].mock.calls).toEqual([]);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

it("names every missing setting instead of failing", async () => {
  expect(oauthReadiness("youtube", {}, "dry_run")).toEqual({
    ready: false,
    missing: [
      "PUBLISH_MODE=live",
      "GOOGLE_OAUTH_CLIENT_ID",
      "GOOGLE_OAUTH_CLIENT_SECRET",
      "GOOGLE_OAUTH_REDIRECT_URI",
      "VAULT_KEY (32 random bytes, base64)",
    ],
  });
  expect(
    oauthReadiness(
      "instagram",
      { ...env, META_REDIRECT_URI: base + "/accounts", VAULT_KEY: "short" },
      "live",
    ),
  ).toEqual({
    ready: false,
    missing: ["META_REDIRECT_URI ending in /oauth/callback", "VAULT_KEY (32 random bytes, base64)"],
  });
  const refused = await handleStart(
    new Request(base + "/oauth/start", {
      method: "POST",
      body: new URLSearchParams({ brand: DEMO_BRAND_ID, platform: "youtube" }),
      headers: { origin: base, host: "127.0.0.1:3100" },
    }),
    deps({ env: {} }),
  );
  expect(refused.headers.get("location")).toBe("/accounts?result=configuration&platform=youtube");
  for (const origin of ["null", "https://evil.example"]) {
    const forged = await handleStart(
      new Request(base + "/oauth/start", {
        method: "POST",
        body: new URLSearchParams({ brand: DEMO_BRAND_ID, platform: "youtube" }),
        headers: { origin, host: "127.0.0.1:3100" },
      }),
      deps(),
    );
    expect(forged.headers.get("location")).toBe("/accounts?result=forbidden");
  }
  expect((await db.query("SELECT 1 FROM accounts")).rows).toHaveLength(0);
});

it("connects with the right state, once, and never shows a token", async () => {
  const { response, location, cookie, state } = await start(DEMO_BRAND_ID, "youtube");
  expect(response.status).toBe(303);
  const consent = new URL(location);
  expect(consent.origin + consent.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(consent.searchParams.get("redirect_uri")).toBe(env.GOOGLE_OAUTH_REDIRECT_URI);
  expect(response.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
  expect(cookie && state).toBeTruthy();

  youtubeGrant();
  const done = await callback({ state: state!, code: "auth-code" }, cookie);
  expect(done.result).toBe("connected");
  expect(done.location.pathname + done.location.search).toBe(
    "/accounts?result=connected&platform=youtube",
  );
  expect(http).toHaveBeenCalledTimes(2);
  const account = (
    await db.query<Account>("SELECT * FROM accounts WHERE brand_id=$1", [DEMO_BRAND_ID])
  ).rows[0]!;
  expect(account).toMatchObject({ status: "active", mode: "live", external_id: "UCchannel" });
  // Stored only as ciphertext; the response, the page data and the message carry none of it.
  const brand = (await getBrand(db, DEMO_BRAND_ID))!;
  expectNoSecrets(
    account,
    [...done.response.headers],
    await done.response.text(),
    await readChannels(db, brand, "live", clock.now()),
    oauthMessage("connected", "youtube"),
  );

  // The same state again is refused without calling the provider.
  const again = await callback({ state: state!, code: "auth-code" }, cookie);
  expect(again.result).toBe("expired");
  expect(http).toHaveBeenCalledTimes(2);
});

it("refuses a wrong, foreign-session or expired state, and a cancelled consent", async () => {
  const first = await start(DEMO_BRAND_ID, "youtube");
  expect((await callback({ state: "not-the-state", code: "c" }, first.cookie)).result).toBe(
    "expired",
  );
  // Right state from another browser: refused, and the state is spent.
  expect((await callback({ state: first.state!, code: "c" }, "other-session")).result).toBe(
    "expired",
  );
  expect((await callback({ state: first.state!, code: "c" }, first.cookie)).result).toBe("expired");
  const late = await start(DEMO_BRAND_ID, "youtube", first.cookie);
  clock.advance(10 * MINUTE + 1);
  expect((await callback({ state: late.state!, code: "c" }, first.cookie)).result).toBe("expired");
  const cancelled = await start(DEMO_BRAND_ID, "youtube", first.cookie);
  expect(
    (await callback({ state: cancelled.state!, error: "access_denied" }, first.cookie)).result,
  ).toBe("declined");
  expect(http).not.toHaveBeenCalled();
  const a = (await db.query<Account>("SELECT * FROM accounts")).rows[0]!;
  expect((await getAccount(db, a.id)).status).toBe("disconnected");
});

it("refuses a channel already attached to another brand, and a second channel for one brand", async () => {
  const first = await start(DEMO_BRAND_ID, "youtube");
  youtubeGrant("UCshared");
  expect((await callback({ state: first.state!, code: "c" }, first.cookie)).result).toBe(
    "connected",
  );
  const other = await start(second, "youtube", first.cookie);
  youtubeGrant("UCshared");
  const taken = await callback({ state: other.state!, code: "c" }, first.cookie);
  expect(taken.result).toBe("taken");
  expect(taken.location.searchParams.get("other")).toBe("Tech in 24");
  expect(oauthMessage("taken", "youtube", "Tech in 24")).toContain(
    "already attached to Tech in 24",
  );
  const secondAccount = (
    await db.query<Account>("SELECT * FROM accounts WHERE brand_id=$1", [second])
  ).rows[0]!;
  expect(secondAccount).toMatchObject({ status: "disconnected", external_id: null });

  const swap = await start(DEMO_BRAND_ID, "youtube", first.cookie);
  youtubeGrant("UCdifferent");
  expect((await callback({ state: swap.state!, code: "c" }, first.cookie)).result).toBe(
    "different",
  );
  expect(
    (await db.query("SELECT external_id FROM accounts WHERE brand_id=$1", [DEMO_BRAND_ID])).rows,
  ).toEqual([{ external_id: "UCshared" }]);

  // Any number of brands: the second brand connects its own channel.
  const own = await start(second, "youtube", first.cookie);
  youtubeGrant("UCsecond");
  expect((await callback({ state: own.state!, code: "c" }, first.cookie)).result).toBe("connected");
});

it("connects Instagram and reports a provider failure without its details", async () => {
  const first = await start(DEMO_BRAND_ID, "instagram");
  expect(first.location).toMatch(/^https:\/\/www\.instagram\.com\/oauth\/authorize\?/);
  replies.push(
    Response.json({
      data: [
        {
          access_token: meta,
          permissions: "instagram_business_basic,instagram_business_content_publish",
        },
      ],
    }),
    Response.json({ access_token: meta, expires_in: 5184000 }),
    Response.json({ user_id: "17841" }),
  );
  expect((await callback({ state: first.state!, code: "c" }, first.cookie)).result).toBe(
    "connected",
  );
  const failing = await start(DEMO_BRAND_ID, "instagram", first.cookie);
  replies.push(Response.json({ error: { message: access } }, { status: 400 }));
  const failed = await callback({ state: failing.state!, code: "c" }, first.cookie);
  expect(failed.result).toBe("failed");
  expectNoSecrets(failed.location.href, await failed.response.text());
});

it("resumes the same pending connection after operator sign-in and consumes it once", async () => {
  vi.stubEnv("PORT", "3100");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "operator phrase");
  const { cookie, state } = await start(DEMO_BRAND_ID, "youtube");
  const headers = { host: new URL(base).host, origin: base, cookie: `${SESSION_COOKIE}=${cookie}` };
  const url =
    base + "/oauth/callback?" + new URLSearchParams({ state: state!, code: "a+b/c" }).toString();
  const form = await proxy(new NextRequest(url, { method: "POST", headers }));
  expect(form.status).toBe(200);
  const html = await form.text();
  expect(html).toContain('action="/session"');
  const oauth = /name="oauth" value="([^"]+)"/.exec(html)![1]!.replaceAll("&amp;", "&");
  const signed = await proxy(
    new NextRequest(base + "/session", {
      method: "POST",
      headers,
      body: new URLSearchParams({ passphrase: "operator phrase", oauth }),
    }),
  );
  expect(signed.status).toBe(303);
  expect(signed.headers.get("location")).toBe(url);
  headers.cookie += "; " + signed.headers.get("set-cookie")!.split(";")[0]!;
  expect(await (await proxy(new NextRequest(url, { headers }))).text()).toContain('method="post"');
  const request = new NextRequest(url, { method: "POST", headers });
  expect((await proxy(request)).headers.get("x-middleware-next")).toBe("1");
  youtubeGrant();
  expect(
    (await db.query("SELECT 1 FROM system_flags WHERE key LIKE 'oauth:%'")).rows.length,
  ).toBeGreaterThan(0);
  vi.resetModules();
  const { handleCallback: finish } = await import("../src/oauth");
  expect((await finish(request, deps())).headers.get("location")).toContain("result=connected");
  expect((await finish(request, deps())).headers.get("location")).toContain("result=expired");
  expect(http).toHaveBeenCalledTimes(2);
});
