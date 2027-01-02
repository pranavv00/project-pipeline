import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { authorize, session, signIn, signInByLink } from "./access";

// https://nextjs.org/docs/app/api-reference/file-conventions/proxy
/** No matcher exclusions. Every answer, a refusal included, leaves with the same browser rules. */
export async function proxy(request: NextRequest) {
  const nonce = randomBytes(16).toString("base64");
  const policy = contentPolicy(nonce);
  const response = await route(request, nonce, policy);
  for (const [name, value] of Object.entries({
    "Content-Security-Policy": policy,
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  }))
    response.headers.set(name, value);
  if (request.nextUrl.protocol === "https:")
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
  return response;
}

/**
 * Only our own scripts run, and the page can talk only to this server, so injected text can
 * neither execute nor send anything out. Next reads the nonce back from the request's policy.
 * https://nextjs.org/docs/app/guides/content-security-policy
 */
function contentPolicy(nonce: string) {
  // React's development build evaluates code to rebuild server stack traces.
  const development = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development}`,
    // The player and the drawn styles position everything with style attributes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    // Browsers also hold a form's redirect to this list, and connecting an account ends at one.
    "form-action 'self' https://accounts.google.com https://www.instagram.com https://www.facebook.com",
  ].join("; ");
}

/** Even a public form must pass the host and origin checks. */
async function route(request: NextRequest, nonce: string, policy: string): Promise<Response> {
  const { pathname, protocol } = request.nextUrl;
  const read = request.method === "GET" || request.method === "HEAD";
  const status = authorize(request.headers, protocol, !read);
  if (status === 403) return new Response("Forbidden", { status });
  if (pathname === "/session") {
    if (request.method === "POST") return session(request);
    if (request.method === "GET" && request.nextUrl.searchParams.has("key"))
      return signInByLink(request);
    if (read) return signIn();
  }
  if (pathname === "/oauth/callback" && read) {
    // The provider navigation omits Strict cookies. Submit from our own document, keeping
    // the query on the current URL and never interpolating provider input into HTML.
    return new Response(
      `<!doctype html><title>Connecting · Studio</title>
<form method="post"><button>Continue connecting</button></form>
<script nonce="${nonce}">document.forms[0].submit()</script>`,
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
  if (status === 401) {
    if (pathname === "/oauth/callback" && request.method === "POST")
      return signIn(false, request.nextUrl.searchParams.toString());
    if (read && request.headers.get("accept")?.includes("text/html"))
      return new Response(null, {
        status: 303,
        headers: {
          Location: new URL("/session", protocol + "//" + request.headers.get("host")).href,
          "Cache-Control": "no-store",
        },
      });
    return new Response("Sign in required", { status });
  }
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  return NextResponse.next({ request: { headers } });
}
