import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../src/app/media/[id]/route";
import { cover } from "../src/covers";

const get = vi.fn<() => Promise<Uint8Array>>();
vi.mock("../src/runtime", () => ({
  runtime: () => ({
    db: { query: () => ({ rows: [{ kind: "thumbnail", storage_key: "demo" }] }) },
  }),
  mediaStore: () => ({ get }),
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
