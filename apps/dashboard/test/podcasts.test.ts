import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as create } from "../src/app/api/podcast/route";
import { DELETE, GET, POST as again, PUT } from "../src/app/api/podcast/[id]/route";
import { listPodcasts, rangeOf } from "../src/podcasts";
import { clock, shares } from "../src/screens/podcast/model";

// The edit itself is tested in @studio/media; here a run only has to be started, once.
const spawned = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => ({
  ...(await load<object>()),
  spawn: (...args: unknown[]) => {
    spawned(...args);
    return { once: () => {}, pid: undefined, exitCode: null, signalCode: null };
  },
}));

const host = "localhost:3210";
let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "podcasts-"));
  vi.stubEnv("STUDIO_PODCAST_DIR", home);
  vi.stubEnv("PORT", "3210");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "");
  vi.stubEnv("STUDIO_SURFACE", "desktop");
  vi.spyOn(process, "cwd").mockReturnValue(join(import.meta.dirname, ".."));
  spawned.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(home, { recursive: true, force: true });
});

const ask = (method: string, path: string, body?: BodyInit, headers: object = {}) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, ...(method !== "GET" && { origin: "http://" + host }), ...headers },
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.concat([Buffer.from("\0\0\0\x18ftypisom"), Buffer.alloc(88, 7)]);

async function begin(size = video.length) {
  const answer = await create(
    ask("POST", "/api/podcast", JSON.stringify({ name: "talk.mov", size, own: true })),
  );
  return ((await answer.json()) as { id: string }).id;
}
const put = async (id: string, from: number, piece: Buffer) => {
  const answer = await PUT(
    ask("PUT", `/api/podcast/${id}?from=${from}`, new Uint8Array(piece)),
    at(id),
  );
  return { status: answer.status, ...((await answer.json()) as object) };
};

it("joins the pieces, ignores one sent twice, and starts one edit", async () => {
  const id = await begin();
  expect(await put(id, 0, video.subarray(0, 60))).toEqual({ status: 200, received: 60 });
  expect(await put(id, 0, video.subarray(0, 60))).toEqual({ status: 200, received: 60 });
  expect((await listPodcasts())[0]).toMatchObject({ state: "uploading", received: 60 });
  expect(spawned).not.toHaveBeenCalled();
  expect(await put(id, 60, video.subarray(60))).toEqual({ status: 200, received: video.length });
  expect(await readFile(join(home, id, "source"))).toEqual(video);
  expect((await listPodcasts())[0]).toMatchObject({ name: "talk.mov", state: "working", step: 0 });
  expect((await put(id, 0, video)).status).toBe(409);
  expect(spawned).toHaveBeenCalledOnce();
});

it("gives the edit none of the server's secrets", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "secret");
  const id = await begin();
  await put(id, 0, video);
  const { env } = spawned.mock.calls[0]![2] as { env: object };
  expect(Object.keys(env)).not.toContain("ANTHROPIC_API_KEY");
});

it("takes only videos that are the operator's own and fit what was announced", async () => {
  const unowned = await create(
    ask("POST", "/api/podcast", JSON.stringify({ name: "a.mp4", size: 9 })),
  );
  expect(unowned.status).toBe(400);
  expect(await readdir(home)).toEqual([]);
  const id = await begin(200);
  expect((await put(id, 0, Buffer.from("#EXTM3U\nfile:///etc/passwd"))).status).toBe(415);
  expect((await put(id, 0, Buffer.concat([video, video, video]))).status).toBe(400);
});

it("refuses another site, a path outside its folder, and the hosted Studio", async () => {
  const id = await begin();
  const foreign = ask("DELETE", "/api/podcast/" + id, undefined, {
    origin: "https://evil.example",
  });
  expect((await DELETE(foreign, at(id))).status).toBe(403);
  expect(await listPodcasts()).toHaveLength(1);
  expect((await DELETE(ask("DELETE", "/x"), at("../../etc"))).status).toBe(404);
  vi.stubEnv("STUDIO_SURFACE", "hosted");
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(503);
});

it("says an edit stopped when its process is gone, and starts it again", async () => {
  const id = await begin();
  await put(id, 0, video);
  await writeFile(
    join(home, id, "status.json"),
    JSON.stringify({ state: "working", step: 2, pid: 2 ** 30, startedAt: new Date() }),
  );
  expect((await listPodcasts())[0]).toMatchObject({ state: "failed" });
  expect((await again(ask("POST", "/x"), at(id))).status).toBe(204);
  expect((await listPodcasts())[0]).toMatchObject({ state: "working", step: 0 });
  expect(spawned).toHaveBeenCalledTimes(2);
});

it("plays any part of a finished edit, downloads it, and removes it", async () => {
  const id = await begin();
  expect((await GET(ask("GET", "/x"), at(id))).status).toBe(404);
  await mkdir(join(home, id), { recursive: true });
  await writeFile(join(home, id, "edit.mp4"), "0123456789");
  await writeFile(
    join(home, id, "status.json"),
    JSON.stringify({ state: "done", durationMs: 1, shots: [], talkMs: [1, 1] }),
  );
  const part = await GET(ask("GET", "/x", undefined, { range: "bytes=2-4" }), at(id));
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([
    206,
    "bytes 2-4/10",
    "234",
  ]);
  const whole = await GET(ask("GET", "/x?download"), at(id));
  expect(whole.headers.get("content-disposition")).toContain("talk-edit.mp4");
  expect(await whole.text()).toBe("0123456789");
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
  expect(await readdir(home)).toEqual([]);
});

it("reads ranges, clocks and shares", () => {
  expect(rangeOf("bytes=5-", 10)).toEqual({ start: 5, end: 9 });
  expect(rangeOf("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
  expect(rangeOf("bytes=0-99", 10)).toEqual({ start: 0, end: 9 });
  expect(rangeOf("bytes=10-", 10)).toBeNull();
  expect(rangeOf("nonsense", 10)).toBeNull();
  expect([clock(247_000), clock(3_727_000)]).toEqual(["4:07", "1:02:07"]);
  expect(shares([1, 2])).toEqual([33, 67]);
  expect(shares([0, 0])).toEqual([0, 0]);
});
