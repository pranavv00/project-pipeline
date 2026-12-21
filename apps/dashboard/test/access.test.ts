import { spawnSync } from "node:child_process";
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

it("allows a passwordless demo only on loopback on this port", async () => {
  vi.stubEnv("DASHBOARD_ALLOWED_HOSTS", "office.example, studio.example:3210");
  expect((await send("/today", "POST", { origin })).status).toBe(200);
  expect((await send("/today", "GET", { host: "127.0.0.1:3210" })).status).toBe(200);
  expect((await send("/today", "GET", { host: "localhost:3000" })).status).toBe(403);
  expect((await send("/today", "GET", { host: "studio.example:3210" })).status).toBe(403);
  vi.stubEnv("DASHBOARD_PASSPHRASE", "test");
  expect((await send("/today")).status).toBe(401);
  expect((await send("/today", "GET", { host: "studio.example:3210" })).status).toBe(401);
});

it("refuses live startup without a passphrase", () => {
  const result = spawnSync(process.execPath, ["next.config.mjs"], {
    cwd: resolve(import.meta.dirname, ".."),
    env: { ...process.env, PUBLISH_MODE: "live", DASHBOARD_PASSPHRASE: " " },
    encoding: "utf8",
  });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("DASHBOARD_PASSPHRASE");
});

it("delays failures and throttles simultaneous attempts", async () => {
  vi.stubEnv("DASHBOARD_PASSPHRASE", "correct");
  const began = Date.now();
  const attempts = await Promise.all(
    ["wrong", "wrong"].map((passphrase) => send("/session", "POST", { origin }, { passphrase })),
  );
  expect(Date.now() - began).toBeGreaterThanOrEqual(950);
  expect(attempts.map((r) => r.status).sort()).toEqual([401, 429]);
  for (const r of attempts) expect(r.headers.has("set-cookie")).toBe(false);
});

it("requires a live session for pages, actions and callback completion and revokes it on logout", async () => {
  vi.stubEnv("PUBLISH_MODE", "live");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "correct");
  expect((await send("/today")).status).toBe(401);
  expect((await send("/today", "POST", { origin, "next-action": "decision" })).status).toBe(401);
  const callback = await send("/oauth/callback?state=abc&code=secret");
  expect(await callback.text()).toContain('method="post"');
  expect((await send("/oauth/callback", "POST", { origin })).status).toBe(401);
  const signed = await send("/session", "POST", { origin }, { passphrase: "correct" });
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
  vi.stubEnv("DASHBOARD_PASSPHRASE", "required");
  await expect(switchPublishing(new FormData())).rejects.toThrow("Forbidden");
});
