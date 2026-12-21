import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const COOKIE = "studio-operator";
const lifetime = 8 * 3600;
// One local Next server. Restarting it invalidates every outstanding session.
const shared = globalThis as typeof globalThis & {
  studioAccess?: { sessions: Map<string, number>; retryAt: number };
};
const access = (shared.studioAccess ??= { sessions: new Map<string, number>(), retryAt: 0 });

function token(headers: Headers) {
  return headers.get("cookie")?.match(/(?:^|;\s*)studio-operator=([\w-]+)(?:;|$)/)?.[1] ?? "";
}

/** Match the serialized browser origin, including its port, without parsing untrusted URLs. */
export function sameOrigin(headers: Headers, protocol: string) {
  const host = headers.get("host")?.toLowerCase();
  return !!host && headers.get("origin") === protocol + "//" + host;
}

/** Apply the same request policy at the proxy and at every mutation boundary. */
export function authorize(headers: Headers, protocol: string, write: boolean) {
  const host = headers.get("host")?.toLowerCase() ?? "";
  const server = process.env;
  const port = server.PORT || "3000";
  const suffix = port === (protocol === "https:" ? "443" : "80") ? "" : ":" + port;
  const local = host === "localhost" + suffix || host === "127.0.0.1" + suffix;
  const extra = process.env.DASHBOARD_ALLOWED_HOSTS?.toLowerCase()
    .split(",")
    .map((s) => s.trim());
  if (!host || (!local && !extra?.includes(host)) || (write && !sameOrigin(headers, protocol)))
    return 403;
  if (!process.env.DASHBOARD_PASSPHRASE?.trim())
    return local && (process.env.PUBLISH_MODE || "dry_run") === "dry_run" ? 200 : 403;
  return (access.sessions.get(token(headers)) ?? 0) > Date.now() ? 200 : 401;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Issue or revoke an opaque, server-expiring session after the host and origin checks. */
export async function session(request: Request) {
  const passphrase = process.env.DASHBOARD_PASSPHRASE;
  if (!passphrase?.trim()) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const logout = form?.get("logout") === "1";
  let value = "";
  if (!logout) {
    // Reserve the attempt before comparison so concurrent requests cannot skip the delay.
    const now = Date.now();
    if (access.retryAt > now)
      return new Response("Try again shortly", { status: 429, headers: { "Retry-After": "1" } });
    access.retryAt = now + 1000;
    // https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b
    const supplied = form?.get("passphrase");
    if (
      !timingSafeEqual(digest(typeof supplied === "string" ? supplied : ""), digest(passphrase))
    ) {
      await delay(1000);
      return signIn(true);
    }
    access.retryAt = 0;
    for (const [id, expires] of access.sessions) if (expires <= now) access.sessions.delete(id);
    value = randomBytes(32).toString("base64url");
    access.sessions.set(value, now + lifetime * 1000);
  }
  access.sessions.delete(token(request.headers));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(
        logout ? "/session" : "/today",
        new URL(request.url).protocol + "//" + request.headers.get("host"),
      ).href,
      "Cache-Control": "no-store",
      "Set-Cookie": `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${logout ? 0 : lifetime}${secure}`,
    },
  });
}

/** A standalone form so no application routes or assets need anonymous access. */
export function signIn(failed = false) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · Studio</title>
<style>body{color-scheme:dark;background:#121211;color:#faf9f6;font:16px system-ui;margin:18vh auto;padding:1rem;max-width:22rem}
input,button{display:block;box-sizing:border-box;width:100%;padding:.8rem;margin:.6rem 0 1.4rem;border:1px solid #666;border-radius:8px;font:inherit}
button{background:#faf9f6;color:#121211;cursor:pointer}</style>
<h1>Studio</h1><form method="post" action="/session">
<label>Operator passphrase<input type="password" autocomplete="current-password" name="passphrase" required autofocus></label>
${failed ? '<p role="alert">Incorrect passphrase. Try again.</p>' : ""}
<button>Sign in</button></form></html>`,
    {
      status: failed ? 401 : 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
      },
    },
  );
}
