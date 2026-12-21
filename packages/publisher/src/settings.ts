import type { Platform } from "@studio/core";
import type { Client, Clients } from "./vault";

type Env = Record<string, string | undefined>;
export const OAUTH_ENV = {
  youtube: {
    id: "GOOGLE_OAUTH_CLIENT_ID",
    secret: "GOOGLE_OAUTH_CLIENT_SECRET",
    redirect: "GOOGLE_OAUTH_REDIRECT_URI",
  },
  instagram: { id: "META_APP_ID", secret: "META_APP_SECRET", redirect: "META_REDIRECT_URI" },
} as const;

/** Parse a provider once, retaining missing setting names for the dashboard. */
export function oauthSettings(platform: Platform, env: Env) {
  const names = OAUTH_ENV[platform];
  const missing = Object.values(names).filter((name) => !env[name]?.trim());
  const client: Client = {
    clientId: env[names.id]?.trim() ?? "",
    clientSecret: env[names.secret]?.trim() ?? "",
    redirectUri: env[names.redirect]?.trim() ?? "",
  };
  return { client, missing, redirectName: names.redirect };
}

/** Allow unconfigured providers but require a redirect for configured credentials. */
export function clientsFromEnv(env: Env) {
  const clients: Clients = {};
  for (const platform of ["youtube", "instagram"] as const) {
    const { client, redirectName } = oauthSettings(platform, env);
    if (!client.clientId || !client.clientSecret) continue;
    if (!client.redirectUri)
      throw new Error(redirectName + " is required when OAuth credentials are configured");
    clients[platform] = client;
  }
  if (clients.instagram) clients.discovery = clients.instagram;
  return clients;
}

/** Accept only the canonical base64 encoding of a 32-byte vault key. */
export function validVaultKey(value: string | undefined): value is string {
  const bytes = Buffer.from(value ?? "", "base64");
  return bytes.length === 32 && bytes.toString("base64") === value;
}

/** Resolve the quota project without loading credentials. */
export function publishingProject(env: Env = process.env) {
  return env.GOOGLE_PROJECT_ID || "default";
}

/** Parse previous keys only when binding a vault. Validation stays inside the vault. */
export function previousVaultKeys(env: Env) {
  const keys = env.VAULT_PREVIOUS_KEYS?.trim();
  return keys ? keys.split(",").map((key) => key.trim()) : [];
}
