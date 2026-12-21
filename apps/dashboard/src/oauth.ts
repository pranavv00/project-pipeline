// The account-connection round trip, kept free of Next.js so it can be tested end to end.
// https://developers.google.com/identity/protocols/oauth2/web-server#creatingclient
// https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/
// https://datatracker.ietf.org/doc/html/rfc6749#section-10.12 (state binds the callback to the browser)
import { createHash, randomBytes } from "node:crypto";
import { sameOrigin } from "./access";
import {
  BrandId,
  MINUTE,
  Platform,
  type AccountId,
  type Clock,
  type PublishMode,
} from "@studio/core";
import { ensureAccount, getAccount, getBrand, type Db } from "@studio/db";
import { consent, type Clients } from "@studio/publisher";

export const OAUTH_TTL = 10 * MINUTE;
export const CALLBACK_PATH = "/oauth/callback";
export const SESSION_COOKIE = "studio-session";

type Env = Record<string, string | undefined>;
export interface OAuthClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
export type Readiness = { ready: true; client: OAuthClient } | { ready: false; missing: string[] };

function validVaultKey(value: string | undefined) {
  const bytes = Buffer.from(value ?? "", "base64");
  return bytes.length === 32 && bytes.toString("base64") === value;
}

/**
 * The OAuth client settings per platform. These are the names the publisher binding in
 * packages/workflows/src/publishing/publisher.ts and .env.example use; keep the three in step.
 */
export const OAUTH_ENV = {
  youtube: {
    id: "GOOGLE_OAUTH_CLIENT_ID",
    secret: "GOOGLE_OAUTH_CLIENT_SECRET",
    redirect: "GOOGLE_OAUTH_REDIRECT_URI",
  },
  instagram: { id: "META_APP_ID", secret: "META_APP_SECRET", redirect: "META_REDIRECT_URI" },
} as const satisfies Record<Platform, { id: string; secret: string; redirect: string }>;

/** List exactly what the environment lacks before a real account can be connected. */
export function oauthReadiness(platform: Platform, env: Env, mode: PublishMode): Readiness {
  const names = OAUTH_ENV[platform];
  const missing: string[] = [];
  if (mode !== "live") missing.push("PUBLISH_MODE=live");
  for (const name of [names.id, names.secret, names.redirect])
    if (!env[name]?.trim()) missing.push(name);
  const redirect = env[names.redirect]?.trim();
  if (redirect) {
    let path = "";
    try {
      path = new URL(redirect).pathname;
    } catch {
      /* reported below */
    }
    if (path !== CALLBACK_PATH) missing.push(names.redirect + " ending in " + CALLBACK_PATH);
  }
  if (!validVaultKey(env.VAULT_KEY)) missing.push("VAULT_KEY (32 random bytes, base64)");
  if (missing.length) return { ready: false, missing };
  return {
    ready: true,
    client: {
      clientId: env[names.id]!.trim(),
      clientSecret: env[names.secret]!.trim(),
      redirectUri: redirect!,
    },
  };
}

interface Grant {
  session: string;
  platform: Platform;
  brandId: BrandId;
  accountId: AccountId;
  expires: number;
}
const digest = (state: string) => createHash("sha256").update(state).digest("hex");

/** A random value suitable for the session cookie or the OAuth state. */
export function randomToken() {
  return randomBytes(32).toString("base64url");
}

/** Remove and return the grant, so a state works at most once whatever happens next. */
async function take(db: Db, state: string) {
  // https://www.postgresql.org/docs/current/sql-delete.html
  const result = await db.query<{ value: Grant }>(
    "DELETE FROM system_flags WHERE key=$1 RETURNING value",
    ["oauth:" + digest(state)],
  );
  return result.rows[0]?.value;
}

export interface Connector {
  connect?: (id: AccountId, code: string, state: string, expected: string) => Promise<void>;
}
export interface OAuthDeps {
  db: Db;
  clock: Clock;
  mode: PublishMode;
  env: Env;
  /** Build the publisher that owns the vault, for the given clients and HTTP function. */
  connector(clients: Clients, http: typeof fetch): Connector;
  http?: typeof fetch;
}

export type StartResult =
  | { ok: true; url: string }
  | { ok: false; result: "configuration"; missing: string[] }
  | { ok: false; result: "unknown_brand" };

/** Issue a one-use state bound to this browser session, the provider and the brand's account. */
export async function startConnection(
  deps: OAuthDeps,
  input: { session: string; brand: string; platform: string },
): Promise<StartResult> {
  const platform = Platform.parse(input.platform);
  const readiness = oauthReadiness(platform, deps.env, deps.mode);
  if (!readiness.ready) return { ok: false, result: "configuration", missing: readiness.missing };
  const brandId = BrandId.safeParse(input.brand);
  if (!brandId.success || !(await getBrand(deps.db, brandId.data)))
    return { ok: false, result: "unknown_brand" };
  // One row per brand and platform: reconnecting reuses it, a second channel cannot be added.
  const account = await ensureAccount(deps.db, brandId.data, platform, "live");
  const now = +deps.clock.now();
  // Keep pending grants across dashboard restarts without storing either browser secret.
  await deps.db.query("DELETE FROM system_flags WHERE key LIKE 'oauth:%' AND updated_at <= $1", [
    new Date(now - OAUTH_TTL),
  ]);
  const state = randomToken();
  const grant: Grant = {
    session: digest(input.session),
    platform,
    brandId: brandId.data,
    accountId: account.id,
    expires: now + OAUTH_TTL,
  };
  await deps.db.query("INSERT INTO system_flags (key,value,updated_at) VALUES ($1,$2::jsonb,$3)", [
    "oauth:" + digest(state),
    JSON.stringify(grant),
    new Date(now),
  ]);
  return { ok: true, url: consent(platform, readiness.client, state) };
}

export interface FinishResult {
  result: "connected" | "expired" | "declined" | "failed" | "different" | "configuration" | "taken";
  platform?: Platform;
  /** The brand that already owns the account, for "taken". */
  other?: string;
}

const identity = {
  youtube: (url: string) => url.startsWith("https://www.googleapis.com/youtube/v3/channels?"),
  instagram: (url: string) => /^https:\/\/graph\.instagram\.com\/v[\d.]+\/me\?/.test(url),
};

/** Watch the identity lookup so a refused save can be explained. Tokens are never read here. */
function observing(http: typeof fetch, platform: Platform) {
  const seen: { id?: string } = {};
  const wrapped: typeof fetch = async (input, init) => {
    const response = await http(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (response.ok && identity[platform](url)) {
      try {
        const body = (await response.clone().json()) as {
          items?: { id?: unknown }[];
          user_id?: unknown;
        };
        const id = platform === "youtube" ? body.items?.[0]?.id : body.user_id;
        if (typeof id === "string" || typeof id === "number") seen.id = String(id);
      } catch {
        /* the publisher will refuse the malformed body itself */
      }
    }
    return response;
  };
  return { http: wrapped, seen };
}

/** Finish the provider redirect. Every refusal is a fixed code; upstream errors never surface. */
export async function finishConnection(
  deps: OAuthDeps,
  input: { session?: string; state?: string | null; code?: string | null; error?: string | null },
): Promise<FinishResult> {
  const grant = input.state ? await take(deps.db, input.state) : undefined;
  if (
    !grant ||
    !input.session ||
    grant.session !== digest(input.session) ||
    grant.expires <= +deps.clock.now()
  )
    return { result: "expired" };
  if (input.error || !input.code) return { result: "declined", platform: grant.platform };
  const readiness = oauthReadiness(grant.platform, deps.env, deps.mode);
  if (!readiness.ready) return { result: "configuration", platform: grant.platform };
  const account = await getAccount(deps.db, grant.accountId).catch(() => undefined);
  if (!account || account.brand_id !== grant.brandId || account.platform !== grant.platform)
    return { result: "expired", platform: grant.platform };
  const watch = observing(deps.http ?? fetch, grant.platform);
  try {
    const service = deps.connector({ [grant.platform]: readiness.client }, watch.http);
    if (!service.connect) return { result: "configuration", platform: grant.platform };
    await service.connect(account.id, input.code, input.state!, input.state!);
    return { result: "connected", platform: grant.platform };
  } catch {
    if (watch.seen.id) {
      const owner = (
        await deps.db.query<{ id: AccountId; name: string }>(
          `SELECT a.id,b.name FROM accounts a JOIN brands b ON b.id=a.brand_id
           WHERE a.platform=$1 AND a.external_id=$2`,
          [grant.platform, watch.seen.id],
        )
      ).rows[0];
      if (owner && owner.id !== account.id)
        return { result: "taken", platform: grant.platform, other: owner.name };
      if (account.external_id && account.external_id !== watch.seen.id)
        return { result: "different", platform: grant.platform };
    }
    return { result: "failed", platform: grant.platform };
  }
}

const label = { youtube: "YouTube channel", instagram: "Instagram account" };

/** Plain words for each outcome, shown on the Accounts screen after the redirect. */
export function oauthMessage(result: string, platform?: string, other?: string) {
  const what = label[platform as Platform] ?? "account";
  switch (result) {
    case "connected":
      return "Connected. The token is sealed in the vault; only the publisher can read it.";
    case "expired":
      return "That sign-in was already used, is older than ten minutes, or was started in another browser. Nothing changed. Press Connect again.";
    case "declined":
      return "Consent was cancelled at the provider. Nothing changed.";
    case "taken":
      return `That ${what} is already attached to ${other ?? "another brand"}. One ${what} belongs to one brand. Nothing changed.`;
    case "different":
      return `This brand already has a different ${what}. Each brand connects one YouTube channel and one Instagram account. Nothing changed.`;
    case "configuration":
      return "Live connection is not configured. See the Connect column for what is missing.";
    case "unknown_brand":
      return "That brand no longer exists. Refresh the page.";
    case "failed":
      return `The provider did not confirm the ${what}. Check the OAuth client, its redirect URI and the granted permissions, then connect again.`;
    case "forbidden":
      return "Refused: the request did not come from this console.";
    default:
      return undefined;
  }
}

/** Read one cookie from a Cookie header without pulling in a parser. */
export function readCookie(header: string | null, name: string) {
  for (const part of header?.split(";") ?? []) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

function redirect(location: string, cookie?: string) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
function accounts(request: Request, params: Record<string, string | undefined>) {
  const url = new URL("/accounts", request.url);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.pathname + url.search;
}

// https://developer.mozilla.org/docs/Web/HTTP/Reference/Headers/Origin
/** POST /oauth/start: same-origin form only; sets the session cookie and sends the browser to consent. */
export async function handleStart(request: Request, deps: OAuthDeps) {
  if (!sameOrigin(request.headers, new URL(request.url).protocol))
    return redirect(accounts(request, { result: "forbidden" }));
  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const platform = field("platform");
  const brand = field("brand");
  const session = readCookie(request.headers.get("cookie"), SESSION_COOKIE) || randomToken();
  const started = Platform.safeParse(platform).success
    ? await startConnection(deps, { session, brand, platform })
    : ({ ok: false, result: "unknown_brand" } as const);
  if (!started.ok) return redirect(accounts(request, { result: started.result, platform }));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  // Lax, so the cookie comes back on the provider's top-level redirect to the callback.
  return redirect(
    started.url,
    `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${secure}`,
  );
}

/** POST /oauth/callback: consume the state, let the publisher exchange the code, report a fixed outcome. */
export async function handleCallback(request: Request, deps: OAuthDeps) {
  const query = new URL(request.url).searchParams;
  const state = query.get("state");
  const outcome = await finishConnection(deps, {
    session: readCookie(request.headers.get("cookie"), SESSION_COOKIE),
    state,
    code: query.get("code"),
    error: query.get("error"),
  }).catch((): FinishResult => ({ result: "failed" }));
  return redirect(
    accounts(request, {
      result: outcome.result,
      platform: outcome.platform,
      other: outcome.other,
    }),
  );
}
