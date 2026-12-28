import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../src/app/media/[id]/route";
import { cover } from "../src/covers";

const get = vi.fn<(key: string, range?: { start: number; end: number }) => Promise<Uint8Array>>();
let kind = "thumbnail";
vi.mock("../src/runtime", () => ({
  runtime: () => ({
    db: { query: () => ({ rows: [{ kind, storage_key: "demo" }] }) },
  }),
  mediaStore: () => ({ get, head: () => Promise.resolve({ sizeBytes: 10 }) }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("serves the stored PNG when FFmpeg is absent and warns once", async () => {
  vi.stubEnv("PATH", "");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const original = await readFile(
    resolve(import.meta.dirname, "../../../packages/workflows/src/demo/media/demo/0.png"),
  );
  get.mockResolvedValue(original);
  const id = "c93c3408-ae26-4822-94f2-373195cb3013";
  for (const size of ["hero", "row"]) {
    const response = await GET(new Request("http://localhost/media/" + id + "?size=" + size), {
      params: Promise.resolve({ id }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer()).equals(original)).toBe(true);
  }
  expect(warn).toHaveBeenCalledTimes(1);
});

it("admits two distinct covers at once and releases slots on storage failure", async () => {
  const storage = Promise.withResolvers<Uint8Array>();
  const load = vi.fn(() => storage.promise);
  const requests = ["a", "b", "c"].map((id) => cover(id, "row", load));
  expect(load).toHaveBeenCalledTimes(2);
  storage.reject(new Error("unavailable"));
  expect((await Promise.allSettled(requests)).map((r) => r.status)).toEqual([
    "rejected",
    "rejected",
    "rejected",
  ]);
  expect(load).toHaveBeenCalledTimes(3);
});

it("gives a player the part of a video it asks for", async () => {
  kind = "render";
  const video = Buffer.from("0123456789");
  get.mockImplementation((_, range) =>
    Promise.resolve(range ? video.subarray(range.start, range.end + 1) : video),
  );
  const ask = (range?: string) =>
    GET(new Request("http://localhost/media/x", range ? { headers: { range } } : {}), {
      params: Promise.resolve({ id: "c93c3408-ae26-4822-94f2-373195cb3013" }),
    });
  const whole = await ask();
  expect([whole.status, whole.headers.get("accept-ranges"), await whole.text()]).toEqual([
    200,
    "bytes",
    "0123456789",
  ]);
  const part = await ask("bytes=2-4");
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([
    206,
    "bytes 2-4/10",
    "234",
  ]);
  expect((await ask("bytes=50-")).status).toBe(416);
  kind = "thumbnail";
});
