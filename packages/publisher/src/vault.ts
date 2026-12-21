import { createCipheriv, createDecipheriv, randomBytes, createHash, randomUUID } from "node:crypto";
import { DAY, HOUR, type AccountId, type Platform } from "@studio/core";
import { getAccount, recordSpend, type Account } from "@studio/db";
import { z } from "zod";
import { validVaultKey } from "./settings";
import { budget, costs } from "./budget";
import { Fault, type Context } from "./contracts";
import { request, read, remoteId, type Http } from "./http";

export interface Client {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
export type Provider = Platform | "discovery";
export type Clients = Partial<Record<Provider, Client>>;
const endpoints = {
  youtube: "https://accounts.google.com/o/oauth2/v2/auth",
  instagram: "https://www.instagram.com/oauth/authorize",
  discovery: "https://www.facebook.com/v27.0/dialog/oauth",
};
// https://developers.google.com/youtube/data/reference/rest/v3/videos/update
export const titleScope = "https://www.googleapis.com/auth/youtube.force-ssl";
const scopes = {
  youtube: [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
    titleScope,
  ],
  instagram: ["instagram_business_basic", "instagram_business_content_publish"],
  discovery: ["instagram_basic", "instagram_manage_insights", "pages_read_engagement"],
};
const google = "https://oauth2.googleapis.com/token";
export const graph = "https://graph.instagram.com/v27.0/";
export const fb = "https://graph.facebook.com/v27.0/";
const token = z.string().min(1);
const grant = z.object({
  access_token: token,
  expires_in: z.number().positive(),
  refresh_token: token.optional(),
  scope: z.string().optional(),
});
const short = z.object({
  access_token: token,
  permissions: z.union([z.string(), z.array(z.string())]),
});
interface Secrets {
  access: string;
  refresh?: string;
  discovery?: { access: string; node: string };
}

// https://developers.google.com/identity/protocols/oauth2/web-server
// https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/
// https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow/
/** Build the operator's consent link. The dashboard owns the one-use session state. */
export function consent(
  provider: Provider,
  client: Pick<Client, "clientId" | "redirectUri">,
  state: string,
) {
  if (!state) throw new Error("OAuth state required");
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    state,
    response_type: "code",
    scope: scopes[provider].join(provider === "youtube" ? " " : ","),
  });
  if (provider === "youtube") {
    params.set("access_type", "offline");
    params.set("prompt", "consent");
  }
  return endpoints[provider] + "?" + params.toString();
}

function key(value?: string) {
  if (!validVaultKey(value)) throw new Error("VAULT_KEY must be 32 bytes encoded as base64");
  return Buffer.from(value, "base64");
}
function keyId(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 24);
}

/** Construct the private credential boundary. Only authenticated requests leave this closure. */
export function vault(
  c: Context,
  http: Http,
  clients: Clients,
  previous: string[] = [],
  activeKey?: string,
) {
  const active = key(activeKey);
  const keys = new Map([active, ...previous.map(key)].map((k) => [keyId(k), k]));
  function seal(id: string, secrets: Secrets) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", active, iv);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(JSON.stringify(secrets)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  }
  async function open(a: Account) {
    try {
      const row = (
        await c.db.query<{ token_ciphertext: string; token_key_id: string }>(
          `SELECT token_ciphertext, token_key_id
           FROM accounts
           WHERE id = $1 AND mode = 'live'`,
          [a.id],
        )
      ).rows[0]!;
      const bytes = Buffer.from(row.token_ciphertext, "base64");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        keys.get(row.token_key_id)!,
        bytes.subarray(0, 12),
      );
      decipher.setAAD(Buffer.from(a.id));
      decipher.setAuthTag(bytes.subarray(12, 28));
      const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
      return JSON.parse(plain.toString()) as Secrets;
    } catch {
      throw new Fault("auth");
    }
  }
  async function save(
    a: Account,
    secrets: Secrets,
    expires: number,
    permissions: string[],
    external: string,
    connect = false,
  ) {
    const now = c.clock.now();
    const result = await c.db.query(
      `UPDATE accounts
       SET token_ciphertext = $2, token_key_id = $3, token_obtained_at = $4, token_expires_at = $5,
         scopes = $6, external_id = $7, mode = 'live', updated_at = $4,
         health = CASE WHEN $8 THEN '{}'::jsonb ELSE health END,
         last_health_check_at = CASE WHEN $8 THEN NULL ELSE last_health_check_at END,
         status = CASE WHEN $8 THEN 'active' ELSE status END,
         status_reason = CASE WHEN $8 THEN NULL ELSE status_reason END
       WHERE id = $1 AND (external_id IS NULL OR external_id = $7)
       RETURNING id`,
      [
        a.id,
        seal(a.id, secrets),
        keyId(active),
        now,
        new Date(+now + expires * 1000),
        permissions,
        external,
        connect,
      ],
    );
    if (!result.rows.length) throw new Fault("auth");
  }
  async function identify(platform: Platform, access: string) {
    if (platform === "youtube") {
      // https://developers.google.com/youtube/v3/docs/channels/list
      const response = await request(
        http,
        "https://www.googleapis.com/youtube/v3/channels?mine=true&part=id",
        {},
        access,
      );
      return (
        await read(response, z.object({ items: z.array(z.object({ id: remoteId })).length(1) }))
      ).items[0]!.id;
    }
    // https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started/
    return (
      await read(
        await request(http, graph + "me?fields=user_id,username", {}, access),
        z.object({ user_id: remoteId }),
      )
    ).user_id;
  }
  async function connect(
    id: AccountId,
    code: string,
    state: string,
    expected: string,
    discoveryNode?: string,
  ) {
    if (!state || state !== expected || !code) throw new Fault("auth");
    try {
      const a = await getAccount(c.db, id);
      const provider = discoveryNode ? "discovery" : a.platform;
      const client = clients[provider]!;
      const params = {
        client_id: client.clientId,
        client_secret: client.clientSecret,
        redirect_uri: client.redirectUri,
        code,
      };
      if (discoveryNode) {
        // https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow/
        if (a.platform !== "instagram" || !/^\d+$/.test(discoveryNode)) throw new Fault("auth");
        const secrets = await open(a);
        const url = fb + "oauth/access_token?" + new URLSearchParams(params).toString();
        const initial = await read(await request(http, url), z.object({ access_token: token }));
        // https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/
        const exchange = new URLSearchParams({
          client_id: client.clientId,
          client_secret: client.clientSecret,
          grant_type: "fb_exchange_token",
          fb_exchange_token: initial.access_token,
        });
        const long = await read(
          await request(http, fb + "oauth/access_token?" + exchange.toString()),
          grant,
        );
        secrets.discovery = { node: discoveryNode, access: long.access_token };
        await rewrap(a, secrets);
        return;
      }
      let result: z.infer<typeof grant>;
      let granted: string[];
      if (a.platform === "youtube") {
        // https://developers.google.com/identity/protocols/oauth2/web-server
        result = await read(
          await request(http, google, {
            method: "POST",
            body: new URLSearchParams({ ...params, grant_type: "authorization_code" }),
          }),
          grant,
        );
        if (!result.refresh_token) throw new Fault("auth");
        granted = result.scope?.split(" ") ?? [];
      } else {
        // https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/
        const body = new FormData();
        for (const [name, value] of Object.entries({ ...params, grant_type: "authorization_code" }))
          body.set(name, value);
        const response = await request(http, "https://api.instagram.com/oauth/access_token", {
          method: "POST",
          body,
        });
        const initial = await read(
          response,
          z.union([
            short,
            z.object({ data: z.array(short).nonempty() }).transform((v) => v.data[0]!),
          ]),
        );
        granted =
          typeof initial.permissions === "string"
            ? initial.permissions.split(",")
            : initial.permissions;
        const query = new URLSearchParams({
          grant_type: "ig_exchange_token",
          client_secret: client.clientSecret,
          access_token: initial.access_token,
        });
        result = await read(
          await request(http, "https://graph.instagram.com/access_token?" + query.toString()),
          grant,
        );
      }
      // Record partial legacy grants truthfully. Health and the dispatch gate require the full grant.
      const required = scopes[a.platform].filter((s) => s !== titleScope);
      if (!required.every((s) => granted.includes(s))) throw new Fault("auth");
      if (a.platform === "youtube")
        await recordSpend(
          c.db,
          budget(c, a),
          "channels.list",
          randomUUID(),
          costs["channels.list"],
          c.clock.now(),
        );
      const external = await identify(a.platform, result.access_token);
      await save(
        a,
        { access: result.access_token, refresh: result.refresh_token },
        result.expires_in,
        scopes[a.platform].filter((s) => granted.includes(s)),
        external,
        true,
      );
    } catch {
      throw new Fault("auth");
    }
  }
  async function rewrap(a: Account, secrets: Secrets) {
    await c.db.query(
      `UPDATE accounts
       SET token_ciphertext = $2, token_key_id = $3
       WHERE id = $1 AND token_obtained_at = $4`,
      [a.id, seal(a.id, secrets), keyId(active), a.token_obtained_at],
    );
  }
  async function authorized(
    account: Account,
    url: string,
    init: RequestInit = {},
    discovery = false,
  ) {
    const a = await getAccount(c.db, account.id);
    const secrets = await open(a);
    if (!a.token_obtained_at || !a.token_expires_at || !a.external_id) throw new Fault("auth");
    if (discovery) {
      if (!secrets.discovery) throw new Fault("auth");
      return request(http, fb + secrets.discovery.node + url, init, secrets.discovery.access);
    }
    const age = +c.clock.now() - +a.token_obtained_at;
    const left = +a.token_expires_at - +c.clock.now();
    const yt = a.platform === "youtube";
    if (!yt && left <= 0) throw new Fault("auth");
    if (yt ? left < 5 * 60_000 : age >= DAY && (age >= 30 * DAY || left < 12 * HOUR)) {
      try {
        let result: z.infer<typeof grant>;
        if (yt) {
          // https://developers.google.com/identity/protocols/oauth2/web-server
          const client = clients.youtube!;
          const body = new URLSearchParams({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            grant_type: "refresh_token",
            refresh_token: secrets.refresh!,
          });
          result = await read(await request(http, google, { method: "POST", body }), grant);
          secrets.refresh = result.refresh_token ?? secrets.refresh;
        } else {
          // https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/
          const query = new URLSearchParams({
            grant_type: "ig_refresh_token",
            access_token: secrets.access,
          });
          result = await read(
            await request(
              http,
              "https://graph.instagram.com/refresh_access_token?" + query.toString(),
            ),
            grant,
          );
        }
        secrets.access = result.access_token;
        const granted = result.scope?.split(" ") ?? a.scopes;
        await save(
          a,
          secrets,
          result.expires_in,
          scopes[a.platform].filter((s) => granted.includes(s)),
          a.external_id,
        );
      } catch (error) {
        // A refresh timeout or unreadable grant says nothing about revocation.
        throw error instanceof Fault ? error : new Fault("unknown");
      }
    }
    return request(http, url, init, secrets.access);
  }
  return {
    connect,
    authorized,
    graphReader: (id: AccountId) => async (path: string, params: Record<string, string>) => {
      const account = await getAccount(c.db, id);
      if (
        account.platform !== "instagram" ||
        account.mode !== "live" ||
        account.status !== "active"
      )
        throw new Error("HTTP 401");
      const grant = await open(account).then(
        (secrets) => secrets.discovery,
        () => {
          throw new Error("HTTP 401");
        },
      );
      if (!grant || !account.token_obtained_at || !account.token_expires_at || !account.external_id)
        throw new Error("HTTP 401");
      const { node, access } = grant;
      if (
        !/^\d+$/.test(node) ||
        (path &&
          path !== node &&
          path !== node + "/media" &&
          path !== "ig_hashtag_search" &&
          !/^\d+\/(top_media|recent_media)$/.test(path))
      )
        throw new Error("Invalid discovery edge");
      try {
        const response = await http(
          fb + (path || node) + "?" + new URLSearchParams(params).toString(),
          {
            headers: { Authorization: "Bearer " + access },
            method: "GET",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          },
        );
        const payload: unknown = await response.json().catch(() => ({}));
        // Quota accounting needs the numeric error code, never the provider's message.
        const error = z.object({ error: z.object({ code: z.number() }) }).safeParse(payload);
        // Graph embeds access tokens in paging URLs. The scout needs only their presence.
        const body = JSON.stringify(
          response.ok ? payload : (error.data ?? {}),
          (key, value: unknown) => {
            if (key === "next" || key === "previous") return value ? "available" : undefined;
            if (key === "access_token") return undefined;
            return value;
          },
        );
        const headers: Record<string, string> = {};
        for (const name of [
          "retry-after",
          "x-rate-limit-reset",
          "x-ratelimit-reset",
          "x-rate-limit-remaining",
          "x-ratelimit-remaining",
          "x-app-limit-24hour-remaining",
          "x-user-limit-24hour-remaining",
          "x-app-limit-24hour-reset",
          "x-user-limit-24hour-reset",
          "x-app-usage",
          "x-business-use-case-usage",
        ]) {
          const value = response.headers.get(name);
          if (value) headers[name] = value;
        }
        if (body.includes(access) || JSON.stringify(headers).includes(access)) throw new Error();
        return { status: response.status, body, headers };
      } catch {
        throw new Error("Graph unavailable");
      }
    },
    rotate: async (id: AccountId) => {
      const a = await getAccount(c.db, id);
      await rewrap(a, await open(a));
    },
  };
}
export { scopes };
