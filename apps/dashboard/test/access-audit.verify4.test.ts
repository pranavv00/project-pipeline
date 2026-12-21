import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../src/proxy";

const host = "localhost:3210";
const origin = "http://" + host;

vi.mock("next/headers", () => ({
  headers: () => new Headers({ host, origin }),
}));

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
  vi.stubEnv("DASHBOARD_PASSPHRASE", "correct horse battery staple");
  vi.stubEnv("DASHBOARD_ALLOWED_HOSTS", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("verify4 dashboard: session enforcement across all actions and API routes", () => {
  it("blocks every server action in actions.ts without a session before opening the database", async () => {
    const actions = await import("../src/actions");
    await expect(
      actions.decide({
        id: "00000000-0000-4000-8000-000000000001",
        revision: 1,
        packageId: null,
        target: "approve",
      }),
    ).resolves.toMatchObject({ ok: false });
    await expect(
      actions.reschedule({
        videoId: "00000000-0000-4000-8000-000000000001",
        platform: "youtube",
        slotAt: "2026-12-22T10:00:00.000Z",
        direction: "later",
      }),
    ).resolves.toMatchObject({ ok: false });
    await expect(actions.switchPublishing(new FormData())).rejects.toThrow("Forbidden");
    await expect(actions.autonomy(new FormData())).rejects.toThrow("Forbidden");
    await expect(actions.pause(new FormData())).rejects.toThrow("Forbidden");
    await expect(actions.connectFake(new FormData())).rejects.toThrow("Forbidden");
    await expect(actions.resultSlots(new FormData())).rejects.toThrow("Forbidden");
  });

  it("blocks API reads, media fetches, and OAuth start without a session when passphrase is set", async () => {
    for (const [path, method] of [
      ["/api/live", "GET"],
      ["/api/palette", "GET"],
      ["/media/00000000-0000-4000-8000-000000000001", "GET"],
      ["/oauth/start", "POST"],
    ] as const) {
      const res = await send(path, method, method === "POST" ? { origin } : {});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("blocks cross-origin mutations even when carrying a valid operator session cookie", async () => {
    const signed = await send(
      "/session",
      "POST",
      { origin },
      { passphrase: "correct horse battery staple" },
    );
    expect(signed.status).toBe(303);
    const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
    for (const path of ["/today", "/oauth/start", "/oauth/callback"]) {
      const res = await send(path, "POST", { origin: "https://evil.example", cookie });
      expect(res.status, path).toBe(403);
    }
  });
});
