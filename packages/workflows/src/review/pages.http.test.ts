import type * as Http from "node:http";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { livePages } from "./pages";

let server: Server | undefined;

// A real server answers a public name, since pages inside the network are refused.
vi.mock("node:http", async (load) => {
  const http = await load<typeof Http>();
  return {
    ...http,
    get: (url: URL, { signal }: { signal: AbortSignal }, answer: never) =>
      http.get(
        {
          host: "127.0.0.1",
          port: (server!.address() as AddressInfo).port,
          path: url.pathname,
          signal,
        },
        answer,
      ),
  };
});

async function serve(listener: RequestListener) {
  server = createServer(listener);
  await new Promise<void>((ready) => server!.listen(0, "127.0.0.1", ready));
}
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((closed) => server?.close(closed));
});

it("follows a redirect to a page", async () => {
  await serve((request, response) => {
    if (request.url === "/old") response.writeHead(302, { location: "/new" }).end();
    else response.writeHead(200, { "content-type": "text/html" }).end("<p>Moved here</p>");
  });
  expect(await livePages("http://page.example/old")).toBe("Moved here");
});

it("gives nothing for a redirect that is not an address", async () => {
  await serve((_, response) => response.writeHead(302, { location: "http://[oops" }).end());
  expect(await livePages("http://page.example/")).toBeUndefined();
});

it("gives up at once on a page that is too large", async () => {
  await serve((_, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.on("error", () => {});
    response.write("x".repeat(4_000_000));
  });
  const started = Date.now();
  expect(await livePages("http://page.example/")).toBeUndefined();
  expect(Date.now() - started).toBeLessThan(5_000);
});
