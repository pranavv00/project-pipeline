import { NextResponse, type NextRequest } from "next/server";
import { authorize, session, signIn } from "./access";

// https://nextjs.org/docs/app/api-reference/file-conventions/proxy
/** No matcher exclusions. Even a public form must pass the host and origin checks. */
export async function proxy(request: NextRequest) {
  const { pathname, protocol } = request.nextUrl;
  const read = request.method === "GET" || request.method === "HEAD";
  const status = authorize(request.headers, protocol, !read);
  if (status === 403) return new Response("Forbidden", { status });
  if (pathname === "/session") {
    if (request.method === "POST") return session(request);
    if (read) return signIn();
  }
  if (pathname === "/oauth/callback" && read) {
    // The provider navigation omits Strict cookies. Submit from our own document, keeping
    // the query on the current URL and never interpolating provider input into HTML.
    return new Response(
      `<!doctype html><title>Connecting · Studio</title>
<form method="post"><button>Continue connecting</button></form>
<script>document.forms[0].submit()</script>`,
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "same-origin",
          "X-Frame-Options": "DENY",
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
  const response = NextResponse.next();
  response.headers.set("X-Frame-Options", "DENY");
  return response;
}
