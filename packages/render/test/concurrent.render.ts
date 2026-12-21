import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { readFile, stat } from "node:fs/promises";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { expect, it } from "vitest";
import { temporary } from "../../media/src/ffmpeg/run";
import { browserOptions } from "../src/browser";
import { bundleProject, COMPOSITION_IDS, loadTokens, sampleInput, stillProps } from "../src/index";
import { remotionRenderer } from "../src/driver/renderer";

const inputs = (["9:16", "16:9"] as const).map((aspect, i) =>
  sampleInput({
    components: ["headline_card"],
    aspect,
    tokens: loadTokens("demo"),
    language: i ? "hi" : "en",
    captionStyle: "word_by_word",
    sceneMs: 500,
  }),
);

// Chrome sends the HTTP response and extra headers separately, in either order.
// Delay only the second event until navigation finishes. The real document
// response, scripts, fonts and rendered pixels all come from the live server.
// https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-responseReceivedExtraInfo
function delayHeaders(browser: Awaited<ReturnType<typeof openBrowser>>) {
  const newPage = browser.newPage.bind(browser);
  let delayed = 0;
  browser.newPage = async (options) => {
    const page = await newPage(options);
    const client = page._client();
    const receive = client._onMessage.bind(client);
    const pending: Array<() => void> = [];
    let documentId: unknown;
    client._onMessage = (message, size) => {
      if (message.method === "Network.requestWillBeSent" && message.params.type === "Document")
        documentId = message.params.requestId;
      if (
        message.method === "Network.responseReceivedExtraInfo" &&
        documentId &&
        message.params.requestId === documentId
      ) {
        delayed++;
        pending.push(() => receive(message, size));
      } else receive(message, size);
    };
    const goto = page.goto.bind(page);
    page.goto = async (args) => {
      try {
        return await goto(args);
      } finally {
        client._onMessage = receive;
        for (const deliver of pending) deliver();
      }
    };
    return page;
  };
  return () => delayed;
}

it("renders concurrent stills when document metadata trails page load", async () => {
  await temporary(async (dir) => {
    const serveUrl = await bundleProject({ outDir: join(dir, "bundle") });
    const browser = await openBrowser("chrome", browserOptions);
    const delayed = delayHeaders(browser);
    try {
      const results = await Promise.allSettled(
        inputs.map(async (input, i) => {
          const options = {
            ...browserOptions,
            serveUrl,
            puppeteerInstance: browser,
            inputProps: stillProps(input, "S1", 8),
          };
          const composition = await selectComposition({ ...options, id: COMPOSITION_IDS.still });
          const output = join(dir, i + ".png");
          await renderStill({ ...options, composition, output });
          const png = await readFile(output);
          expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(
            i ? [1920, 1080] : [1080, 1920],
          );
        }),
      );
      for (const result of results) if (result.status === "rejected") throw result.reason;
      expect(delayed()).toBeGreaterThanOrEqual(2);
    } finally {
      await browser.close({ silent: true });
    }
  });
});

// https://nodejs.org/api/http.html#httpcreateserveroptions-requestlistener
it("preserves a real local HTTP error while extra headers are in flight", async () => {
  const server = createServer((_, response) =>
    response.writeHead(404, { "Content-Type": "text/html" }).end("Missing composition"),
  );
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server");
    const browser = await openBrowser("chrome", browserOptions);
    try {
      const delayed = delayHeaders(browser);
      const page = await browser.newPage({
        context: () => null,
        logLevel: "error",
        indent: false,
        pageIndex: 0,
        onBrowserLog: null,
        onLog: () => {},
      });
      const result = await page.goto({
        url: `http://127.0.0.1:${address.port}/index.html`,
        timeout: 30000,
      });
      expect(delayed()).toBe(1);
      expect(result?.status()).toBe(404);
    } finally {
      await browser.close({ silent: true });
    }
  } finally {
    server.close();
  }
});

it("renders two videos from separate production workers at once", async () => {
  await temporary(async (dir) => {
    const results = await Promise.allSettled(
      inputs.map(async (input, i) => {
        const renderer = remotionRenderer();
        try {
          await renderer.run({ kind: "bundle", directory: join(dir, "bundle" + i) });
          const output = join(dir, i + ".mp4");
          await renderer.run({ kind: "video", input, index: 0, output });
          await renderer.run({ kind: "close" });
          expect((await stat(output)).size).toBeGreaterThan(1000);
        } catch (error) {
          renderer.kill();
          throw error;
        }
      }),
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
  });
});
