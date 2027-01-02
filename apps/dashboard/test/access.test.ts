import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { proxy } from "../src/proxy";

const host = "localhost:3210";
const origin = "http://" + host;
function send(
  path: string,
  method = "GET",
  headers: Record<string, string> = {},
  fields?: Record<string, string>,
) {
  return proxy(
    new NextRequest(origin + path, {
      method,
      headers: { host, ...headers },
      body: fields && new URLSearchParams(fields),
    }),
  );
}
beforeEach(() => {
  vi.stubEnv("PORT", "3210");
  vi.stubEnv("PUBLISH_MODE", "dry_run");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "");
  vi.stubEnv("DASHBOARD_ALLOWED_HOSTS", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each([
  ["/today", "GET"],
  ["/today", "POST"],
  ["/api/live", "GET"],
  ["/oauth/start", "POST"],
  ["/oauth/callback", "GET"],
])("refuses foreign hosts on %s %s even with matching origin", async (path, method) => {
  expect(
    (
      await send(path, method, {
        host: "other.example",
        origin: "http://other.example",
        "next-action": "decision",
      })
    ).status,
  ).toBe(403);
});

it.each(["", "null", "https://other.example", "http://localhost:3211", "https://localhost:3210"])(
  "rejects unsafe origin %s without throwing",
  async (value) => {
    for (const path of ["/today", "/oauth/start", "/session", "/oauth/callback"]) {
      expect((await send(path, "POST", value ? { origin: value } : {})).status).toBe(403);
    }
  },
);

it("lets nothing in without a session, even the passwordless demo on loopback", async () => {
  vi.stubEnv("DASHBOARD_ALLOWED_HOSTS", "office.example, studio.example:3210");
  expect((await send("/today", "POST", { origin })).status).toBe(401);
  expect((await send("/api/clip", "GET", { host: "127.0.0.1:3210" })).status).toBe(401);
  expect((await send("/today", "GET", { host: "localhost:3000" })).status).toBe(403);
  expect((await send("/today", "GET", { host: "studio.example:3210" })).status).toBe(403);
  vi.stubEnv("DASHBOARD_PASSPHRASE", "test passphrase");
  expect((await send("/today")).status).toBe(401);
  expect((await send("/today", "GET", { host: "studio.example:3210" })).status).toBe(401);
});

/** Start a server's config the way Next does, after listen(), and return what it printed. */
function startConfig(bind: string, env: Record<string, string>, after = "") {
  return spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { createServer } from "node:net";
    import config from "./next.config.mjs";
    import { PHASE_PRODUCTION_SERVER } from "next/constants.js";
    const server = createServer().listen(0, process.argv[1], async () => {
      process.env.PORT = String(server.address().port);
      try { config(PHASE_PRODUCTION_SERVER); ${after} } finally { server.close(); }
    });
  `,
      bind,
    ],
    { cwd: resolve(import.meta.dirname, ".."), env: { ...process.env, ...env }, encoding: "utf8" },
  );
}

it("prints a sign-in link at startup without a passphrase, and none with one", () => {
  const env = { PUBLISH_MODE: "dry_run", DATABASE_URL: "" };
  const open = startConfig("127.0.0.1", { ...env, DASHBOARD_PASSPHRASE: "" });
  expect(open.stdout).toMatch(
    /Sign in to Studio: http:\/\/127\.0\.0\.1:\d+\/session\?key=[\w-]{43}\n/,
  );
  const guarded = startConfig("127.0.0.1", { ...env, DASHBOARD_PASSPHRASE: "long enough phrase" });
  expect(guarded.stdout).not.toContain("session?key=");
});

it("signs in once by the printed link and prints the next one", async () => {
  const printed: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void printed.push(line));
  // What next.config.mjs leaves for the proxy at startup.
  const key = "startup-key";
  const shared = globalThis as { studioAccess?: { link?: Buffer } };
  shared.studioAccess!.link = createHash("sha256").update(key).digest();
  expect((await send("/session?key=wrong")).status).toBe(401);
  const signed = await send("/session?key=" + key);
  expect(signed.status).toBe(303);
  expect(signed.headers.get("location")).toBe(origin + "/today");
  const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
  expect(cookie).toMatch(/^studio-operator=[\w-]{43}$/);
  expect((await send("/today", "GET", { cookie })).status).toBe(200);
  expect((await send("/api/clip", "DELETE", { cookie, origin })).status).toBe(200);
  // Used once, it opens nothing again. The next link is printed for another browser.
  const again = await send("/session?key=" + key);
  expect(again.status).toBe(401);
  expect(await again.text()).toContain("already used");
  const next = /session\?key=([\w-]+)/.exec(printed.join("\n"))?.[1];
  expect(next).toBeTruthy();
  expect((await send("/session?key=" + next)).status).toBe(303);
  // A passphrase, once set, is the only way in.
  vi.stubEnv("DASHBOARD_PASSPHRASE", "a long enough phrase");
  expect((await send("/session?key=" + next)).status).toBe(401);
});

it.each([
  ["0.0.0.0", "dry_run", "", "", "loopback"],
  ["127.0.0.1", "live", "", " ", "PUBLISH_MODE"],
  ["127.0.0.1", "dry_run", "postgres://localhost/studio", "", "DATABASE_URL"],
  ["127.0.0.1", "dry_run", "", "too short", "12 characters"],
  ["127.0.0.1", "dry_run", "", "", ""],
  ["0.0.0.0", "dry_run", "", "long enough phrase", ""],
])(
  "checks the listening socket at startup (%s %s %s %s)",
  (bind, mode, database, phrase, reason) => {
    const result = startConfig(bind, {
      PUBLISH_MODE: mode,
      DATABASE_URL: database,
      DASHBOARD_PASSPHRASE: phrase,
    });
    expect(result.status, result.stderr).toBe(reason ? 1 : 0);
    if (reason) {
      expect(result.stderr).toContain("DASHBOARD_PASSPHRASE");
      expect(result.stderr).toContain(reason);
    }
  },
);

it("admits the operator immediately while five failures drain one per second", async () => {
  vi.stubEnv("DASHBOARD_PASSPHRASE", "correct phrase");
  const login = (passphrase: string) => send("/session", "POST", { origin }, { passphrase });
  const began = Date.now();
  const failures = Array.from({ length: 5 }, async () => {
    const response = await login("wrong");
    return { response, elapsed: Date.now() - began };
  });
  expect((await login("wrong")).status).toBe(429);
  expect((await login("correct phrase")).status).toBe(303);
  expect(Date.now() - began).toBeLessThan(950);
  for (const [index, { response, elapsed }] of (await Promise.all(failures)).entries()) {
    expect(response.status).toBe(401);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(elapsed).toBeGreaterThanOrEqual(950 * (index + 1));
  }
}, 10000);

it("requires a live session for pages, actions and callback completion and revokes it on logout", async () => {
  vi.stubEnv("PUBLISH_MODE", "live");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "correct phrase");
  expect((await send("/today")).status).toBe(401);
  expect((await send("/today", "POST", { origin, "next-action": "decision" })).status).toBe(401);
  const callback = await send("/oauth/callback?state=abc&code=secret");
  expect(await callback.text()).toContain('method="post"');
  expect(await (await send("/oauth/callback", "POST", { origin })).text()).toContain("Sign in");
  const signed = await send("/session", "POST", { origin }, { passphrase: "correct phrase" });
  expect(signed.status).toBe(303);
  const header = signed.headers.get("set-cookie")!;
  expect(header).toMatch(/HttpOnly; SameSite=Strict; Max-Age=28800/);
  const cookie = header.split(";")[0]!;
  for (const path of ["/today", "/oauth/start", "/oauth/callback"])
    expect((await send(path, "POST", { origin, cookie })).headers.get("x-middleware-next")).toBe(
      "1",
    );
  const time = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 28800001);
  expect((await send("/today", "GET", { cookie })).status).toBe(401);
  time.mockRestore();
  expect((await send("/today", "GET", { cookie })).status).toBe(200);
  const logout = await send("/session", "POST", { origin, cookie }, { logout: "1" });
  expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await send("/today", "GET", { cookie })).status).toBe(401);
});

vi.mock("next/headers", () => ({
  headers: () => new Headers({ host: "localhost:3210", origin: "http://localhost:3210" }),
}));

it("checks the operator again inside the action before opening the database", async () => {
  const { switchPublishing } = await import("../src/actions");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "required phrase");
  await expect(switchPublishing(new FormData())).rejects.toThrow("Forbidden");
});

it("sends every answer, refusals included, with a policy that blocks injected scripts", async () => {
  vi.stubEnv("DASHBOARD_PASSPHRASE", "a long enough phrase");
  const answers = await Promise.all([
    send("/today", "GET", { host: "evil.example" }),
    send("/today"),
    send("/session"),
    send("/oauth/callback?code=x"),
  ]);
  const nonces = answers.map((answer) => {
    const policy = answer.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-/);
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(answer.headers.get("referrer-policy")).toBe("same-origin");
    return /'nonce-([^']+)'/.exec(policy)?.[1];
  });
  expect(new Set(nonces).size).toBe(answers.length);
  expect(await answers[3].text()).toContain(`<script nonce="${nonces[3]}">`);
});
