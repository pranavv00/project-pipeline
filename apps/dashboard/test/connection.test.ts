import { afterEach, expect, it, vi } from "vitest";
import { ask, failureWords } from "../src/ui/connection";

afterEach(() => vi.unstubAllGlobals());
const answer = (reply: () => Promise<Response>) => vi.stubGlobal("fetch", reply);

it("tells an ended sign-in apart from a server that does not answer", async () => {
  answer(() => Promise.resolve(new Response("Sign in required", { status: 401 })));
  expect(await ask()).toEqual({ connection: "signed_out" });

  answer(() => Promise.reject(new TypeError("Failed to fetch")));
  expect(await ask()).toEqual({ connection: "offline" });
  answer(() => Promise.resolve(new Response("broken", { status: 500 })));
  expect(await ask()).toEqual({ connection: "offline" });

  const body = { stamp: "1", heartbeat: null, now: "2026-12-21T06:00:00Z" };
  answer(() => Promise.resolve(Response.json(body)));
  expect(await ask()).toEqual({ connection: "online", body });
});

it("says to sign in only when signing in is what helps", () => {
  expect(failureWords("signed_out")).toMatch(/sign in/i);
  expect(failureWords("offline")).not.toMatch(/sign in/i);
  expect(failureWords("online")).not.toMatch(/sign in|not answering/i);
});
