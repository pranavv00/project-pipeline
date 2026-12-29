import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { temporary } from "../../src/ffmpeg/run";
import { downloadModel, modelBytesHeld, type ModelDownload } from "../../src/transcribe/download";
import { MODEL_REVISION, MODEL_URL } from "../../src/transcribe/model";

const model = Buffer.alloc(300_000, "speech");
const sha256 = createHash("sha256").update(model).digest("hex");
/** Send the range asked for, and stop after `most` bytes as a lost connection would. */
const serve =
  (most = Infinity, body = model) =>
  (req: IncomingMessage, res: ServerResponse) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
    res.writeHead(from ? 206 : 200, {
      "Content-Length": body.length - from,
      ...(from && { "Content-Range": `bytes ${from}-${body.length - 1}/${body.length}` }),
    });
    const part = body.subarray(from, from + most);
    if (part.length === body.length - from) res.end(part);
    else res.write(part, () => setTimeout(() => res.destroy(), 50));
  };

let answer = serve();
let asked: IncomingMessage[] = [];
const server = createServer((req, res) => {
  asked.push(req);
  answer(req, res);
});
let url: string;
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/model.bin`;
});
afterAll(() => server.close());
beforeEach(() => {
  asked = [];
  answer = serve();
});

const get = (target: string, options: Partial<ModelDownload> = {}) =>
  downloadModel(target, {
    signal: new AbortController().signal,
    url,
    sha256,
    bytes: model.length,
    ...options,
  });

it("asks for the pinned revision by default", () => {
  expect(MODEL_URL).toContain(`/resolve/${MODEL_REVISION}/`);
});

it("puts the checked file in place and tells the server nothing about this computer", () =>
  temporary(async (dir) => {
    const target = join(dir, "models", "model.bin");
    const seen: number[] = [];
    await get(target, { onBytes: (n) => seen.push(n) });
    expect(await readFile(target)).toEqual(model);
    expect(await readdir(join(dir, "models"))).toEqual(["model.bin"]);
    expect(seen.at(-1)).toBe(model.length);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url).toBe("/model.bin");
    expect(asked[0]!.headers["user-agent"]).toBe("studio");
    for (const name of ["cookie", "referer", "authorization", "range"])
      expect(asked[0]!.headers).not.toHaveProperty(name);
  }));

it("carries on from where a lost connection stopped", () =>
  temporary(async (dir) => {
    const target = join(dir, "model.bin");
    answer = serve(100_000);
    await expect(get(target)).rejects.toThrow("The connection was lost");
    const held = await modelBytesHeld(target);
    expect(held).toBe(100_000);
    expect(await readdir(dir)).toEqual(["model.bin.part"]);
    answer = serve();
    await get(target);
    expect(asked[1]!.headers.range).toBe("bytes=100000-");
    expect(await readFile(target)).toEqual(model);
  }));

it("starts over when the server ignores the range", () =>
  temporary(async (dir) => {
    const target = join(dir, "model.bin");
    await writeFile(target + ".part", "speech");
    answer = (_, res) => res.end(model);
    await get(target);
    expect(await readFile(target)).toEqual(model);
  }));

it("deletes a file with the wrong digest and leaves an existing model alone", () =>
  temporary(async (dir) => {
    const target = join(dir, "model.bin");
    await writeFile(target, "the old one");
    answer = serve(Infinity, Buffer.alloc(model.length, "other"));
    await expect(get(target)).rejects.toThrow("not the speech model");
    expect(await readFile(target, "utf8")).toBe("the old one");
    expect(await readdir(dir)).toEqual(["model.bin"]);
  }));

it("stops when asked and keeps what arrived", () =>
  temporary(async (dir) => {
    const target = join(dir, "model.bin");
    answer = (_, res) => {
      res.writeHead(200, { "Content-Length": model.length });
      res.write(model.subarray(0, 100_000));
    };
    const stop = new AbortController();
    await expect(
      get(target, { signal: stop.signal, onBytes: (n) => n >= 100_000 && stop.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await modelBytesHeld(target)).toBe(100_000);
  }));

it("gives up on a server that goes silent", () =>
  temporary(async (dir) => {
    answer = () => {};
    await expect(get(join(dir, "model.bin"), { silentMs: 100 })).rejects.toThrow(
      "The connection was lost",
    );
  }));

it("asks for nothing when the disk has no room", () =>
  temporary(async (dir) => {
    await expect(
      get(join(dir, "model.bin"), { free: () => Promise.resolve(model.length) }),
    ).rejects.toThrow("This disk needs 1.1 GB free");
    expect(asked).toEqual([]);
  }));

it("says when the site refuses", () =>
  temporary(async (dir) => {
    answer = (_, res) => res.writeHead(503).end();
    await expect(get(join(dir, "model.bin"))).rejects.toThrow("answered with an error (503)");
  }));
