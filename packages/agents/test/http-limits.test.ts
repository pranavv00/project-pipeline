import { createServer, type Server } from "node:http";
import { createGzip } from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { classifyPollError, fetchHttp, MAX_RESPONSE_BYTES, rss } from "../src/scout/index";

const PORT = 4231;
const base = `http://127.0.0.1:${PORT}`;
const feed = `<?xml version="1.0"?><rss><channel><item><title>Healthy item</title><link>https://feed.example/a</link></item></channel></rss>`;
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/healthy") return res.end(feed);
    // A few KB on the wire that unpack to 64 MB of spaces.
    res.writeHead(200, { "content-type": "application/rss+xml", "content-encoding": "gzip" });
    const gz = createGzip();
    gz.pipe(res);
    gz.write('<?xml version="1.0"?><rss><channel>');
    const chunk = Buffer.alloc(1 << 20, 32);
    let sent = 0;
    const pump = () => {
      while (sent < 64) {
        sent++;
        if (!gz.write(chunk)) return void gz.once("drain", pump);
      }
      gz.end("</channel></rss>");
    };
    res.on("close", () => gz.destroy());
    pump();
  });
  await new Promise<void>((done) => server.listen(PORT, "127.0.0.1", done));
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

it("refuses a compressed answer that unpacks past the limit", async () => {
  const error = await fetchHttp()
    .get(`${base}/bomb`)
    .then(
      () => undefined,
      (e: unknown) => e,
    );
  expect(error).toBeInstanceOf(RangeError);
  expect(classifyPollError(error)).toBe("invalid_response");
  expect(MAX_RESPONSE_BYTES).toBeLessThanOrEqual(8 * 1024 * 1024);
});

it("fails only the oversized feed and keeps the healthy one", async () => {
  const brand = {
    profile: {
      sources: {
        rssFeeds: [
          { url: `${base}/bomb`, name: "bomb" },
          { url: `${base}/healthy`, name: "healthy" },
        ],
      },
    },
  };
  const items = await rss(fetchHttp()).poll(brand as never);
  expect(items.map((i) => i.title)).toEqual(["Healthy item"]);
});
