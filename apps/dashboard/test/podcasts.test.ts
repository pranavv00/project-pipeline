import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type * as ChildProcess from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as create } from "../src/app/api/podcast/route";
import { DELETE, GET, POST as again, PUT } from "../src/app/api/podcast/[id]/route";
import { podcasts } from "../src/podcasts";
import { rangeOf } from "../src/range";
import { clock, shares, strip } from "../src/screens/podcast/model";
import { signedIn } from "./signed-in";

const cookie = signedIn();

// The edit itself is tested in @studio/media. Here a small stand-in takes its place, as a real
// process with the real command line, group and environment, so stopping it is tested for real.
const spawned = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => {
  const real = await load<typeof ChildProcess>();
  return {
    ...real,
    spawn: (node: string, args: string[], options: object) => {
      spawned(node, args, options);
      return real.spawn(node, ["-e", STAND_IN, ...args.slice(2)], options);
    },
  };
});
const STAND_IN = `
  const [job, folder] = process.argv.slice(1);
  const fs = require("node:fs");
  const say = (s) => { fs.writeFileSync(folder + "/n", JSON.stringify(s)); fs.renameSync(folder + "/n", folder + "/status.json"); };
  say({ state: "working", step: 1, pid: process.pid, startedAt: new Date() });
  require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", folder], { stdio: "ignore" });
  if (fs.readFileSync(folder + "/source").includes("FAIL")) { say({ state: "failed", message: "No faces" }); process.kill(-process.pid, "SIGKILL"); }
  else setInterval(() => {}, 1000);
`;
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const statusOf = async (id: string) =>
  JSON.parse(await readFile(join(home, id, "status.json"), "utf8")) as { pid: number };

const host = "localhost:3210";
let home: string;
beforeEach(async () => {
  // A letter outside English, as in many home folders, and no locale to print it with.
  home = await mkdtemp(join(tmpdir(), "podcásts-"));
  vi.stubEnv("LANG", "");
  vi.stubEnv("LC_ALL", "");
  vi.stubEnv("STUDIO_PODCAST_DIR", home);
  // The one edit at a time is across all three editors.
  vi.stubEnv("STUDIO_CLIP_DIR", home + "-clips");
  vi.stubEnv("STUDIO_SHORTS_DIR", home + "-shorts");
  vi.stubEnv("PORT", "3210");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "");
  vi.stubEnv("STUDIO_SURFACE", "desktop");
  vi.spyOn(process, "cwd").mockReturnValue(join(import.meta.dirname, ".."));
  spawned.mockClear();
});
afterEach(async () => {
  for (const p of await podcasts.list()) await podcasts.remove(p.id);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const folder of [home, home + "-clips", home + "-shorts"])
    await rm(folder, { recursive: true, force: true });
});

const ask = (method: string, path: string, body?: BodyInit, headers: object = {}) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, cookie, ...(method !== "GET" && { origin: "http://" + host }), ...headers },
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.concat([Buffer.from("\0\0\0\x18ftypisom"), Buffer.alloc(88, 7)]);

const broken = Buffer.concat([video, Buffer.from("FAIL")]);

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
  expect((await podcasts.list())[0]).toMatchObject({ state: "uploading", received: 60 });
  expect(spawned).not.toHaveBeenCalled();
  expect(await put(id, 60, video.subarray(60))).toEqual({ status: 200, received: video.length });
  expect(await readFile(join(home, id, "source"))).toEqual(video);
  expect((await podcasts.list())[0]).toMatchObject({ name: "talk.mov", state: "working", step: 1 });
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
  expect((await put(id, 0, Buffer.concat([video, video, video]))).status).toBe(400);
  for (const text of ["#EXTM3U\nfile:///etc/passwd", "<!--skip--><MPD>", "<?a\nskip?><MPD/>"]) {
    const other = await begin(200);
    expect((await put(other, 0, Buffer.from(text))).status).toBe(415);
  }
  // A refused file leaves nothing behind to carry on with.
  expect((await podcasts.list()).map((p) => p.id)).toEqual([id]);
});

it("refuses another site, a path outside its folder, and the hosted Studio", async () => {
  const id = await begin();
  const foreign = ask("DELETE", "/api/podcast/" + id, undefined, {
    origin: "https://evil.example",
  });
  expect((await DELETE(foreign, at(id))).status).toBe(403);
  expect(await podcasts.list()).toHaveLength(1);
  expect((await DELETE(ask("DELETE", "/x"), at("../../etc"))).status).toBe(404);
  vi.stubEnv("STUDIO_SURFACE", "hosted");
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(503);
});

it("starts one edit however many times Try again is pressed", async () => {
  const id = await begin(broken.length);
  await put(id, 0, broken);
  await vi.waitFor(async () => expect((await podcasts.list())[0]!.state).toBe("failed"));
  await writeFile(join(home, id, "source"), Buffer.concat([video, Buffer.from("fine")]));
  const answers = await Promise.all([1, 2, 3].map(() => again(ask("POST", "/x"), at(id))));
  expect(answers.map((a) => a.status).sort()).toEqual([204, 409, 409]);
  expect(spawned).toHaveBeenCalledTimes(2);
});

it("stops a running edit when it is removed, even one an earlier server started", async () => {
  const id = await begin();
  await put(id, 0, video);
  const { pid } = await statusOf(id);
  expect(alive(pid)).toBe(true);
  // Nothing in this server's memory names the process; only the folder does.
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
  await vi.waitFor(() => expect(alive(pid)).toBe(false));
  expect(await readdir(home)).toEqual([]);
});

it("also ends what an edit started when the edit itself has died", async () => {
  const id = await begin();
  await put(id, 0, video);
  const { pid } = await statusOf(id);
  const left = () =>
    execFileSync("ps", ["-ax", "-o", "pgid="], { encoding: "utf8" })
      .split("\n")
      .filter((line) => Number(line) === pid).length;
  await vi.waitFor(() => expect(left()).toBe(2));
  process.kill(pid, "SIGKILL");
  await vi.waitFor(() => expect(left()).toBe(1));
  expect((await podcasts.list())[0]).toMatchObject({ state: "failed" });
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
  expect(left()).toBe(0);
});

it("never stops another program that now has the edit's number", async () => {
  const id = await begin();
  await put(id, 0, video);
  const { pid } = await statusOf(id);
  process.kill(-pid, "SIGKILL");
  await vi.waitFor(() => expect(alive(pid)).toBe(false));
  // This test's own process stands for that other program.
  await writeFile(
    join(home, id, "status.json"),
    JSON.stringify({ state: "working", step: 2, pid: process.pid, startedAt: new Date() }),
  );
  expect((await podcasts.list())[0]).toMatchObject({ state: "failed" });
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
});

it("offers another try when the copy finished but no edit started", async () => {
  const id = await begin();
  await writeFile(join(home, id, "source"), video);
  expect((await podcasts.list())[0]).toMatchObject({ state: "failed" });
  expect((await again(ask("POST", "/x"), at(id))).status).toBe(204);
  expect((await podcasts.list())[0]).toMatchObject({ state: "working" });
});

it("still shows a podcast whose records are damaged, and removes it", async () => {
  const id = await begin();
  await put(id, 0, video);
  const { pid } = await statusOf(id);
  process.kill(-pid, "SIGKILL");
  for (const name of ["status.json", "podcast.json"]) {
    await writeFile(join(home, id, name), "");
    expect(await podcasts.list()).toMatchObject([{ id, state: "failed" }]);
  }
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
  expect(await readdir(home)).toEqual([]);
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
  for (const other of ["", "nonsense", "bytes=0-1,4-5", "items=0-1"])
    expect(rangeOf(other, 10)).toBe("all");
  expect([clock(247_000), clock(3_727_000)]).toEqual(["4:07", "1:02:07"]);
  expect(shares([1, 2])).toEqual([33, 67]);
  expect(shares([0, 0])).toEqual([0, 0]);
  const shots = [
    { startMs: 0, endMs: 500, view: "wide" as const },
    { startMs: 500, endMs: 2000, view: 1 },
  ];
  expect(strip(shots, 2000)).toBe(
    "linear-gradient(to right, var(--seat-wide) 0.000% 25.000%, var(--seat-1) 25.000% 100.000%)",
  );
});

it("shows a note of the wrong shape as a damaged recording, lists the rest, and removes it", async () => {
  const folder = async (about: string, status?: string) => {
    const id = randomUUID();
    await mkdir(join(home, id));
    await writeFile(join(home, id, "podcast.json"), about);
    if (status !== undefined) await writeFile(join(home, id, "status.json"), status);
    await writeFile(join(home, id, "source"), "0123456789");
    return id;
  };
  const ok = JSON.stringify({ name: "a.mp4", size: 10, modified: 0, createdAt: "2026-12-31" });
  const good = await folder(ok, JSON.stringify({ state: "failed", message: "Good" }));
  const bad = [];
  for (const about of ["{}", "null", "[]", '"hi"', '{"name":5,"size":10,"createdAt":7}'])
    bad.push(await folder(about));
  bad.push(await folder('{"name":"x","size":10}'));
  for (const status of [
    "{}",
    '{"state":"done"}',
    '{"state":"done","durationMs":"x","shots":"y","talkMs":5}',
    '{"state":"working"}',
    '{"state":"working","step":1,"pid":"1; rm -rf /","startedAt":"x"}',
    '{"state":"working","step":1,"pid":1,"startedAt":"x"}',
    '{"state":"failed"}',
    '{"state":"failed","message":{"a":1}}',
    '{"state":"exploded"}',
  ])
    bad.push(await folder(ok, status));
  const listed = await podcasts.list();
  expect(listed.find((p) => p.id === good)).toMatchObject({ state: "failed", message: "Good" });
  for (const id of bad) {
    const item = listed.find((p) => p.id === id);
    expect(item?.state, id).toBe("failed");
    expect(item && "message" in item && typeof item.message).toBe("string");
    expect(typeof item?.createdAt).toBe("string");
    expect((await DELETE(ask("DELETE", `/api/podcast/${id}`), at(id))).status).toBe(204);
  }
  expect(await readdir(home)).toEqual([good]);
});

const stateOf = async (id: string) => (await podcasts.list()).find((p) => p.id === id)?.state;

it("edits one recording at a time, the next once the one before ends or is removed", async () => {
  const [first, second, third] = [await begin(), await begin(), await begin()];
  for (const id of [first, second, third]) await put(id, 0, video);
  expect(await stateOf(first)).toBe("working");
  expect(await stateOf(second)).toBe("waiting");
  expect(await stateOf(third)).toBe("waiting");
  expect(spawned).toHaveBeenCalledOnce();
  // One removed while it waits never starts.
  expect((await DELETE(ask("DELETE", "/x"), at(third))).status).toBe(204);
  expect(await readdir(home)).not.toContain(third);
  expect((await again(ask("POST", "/x"), at(second))).status).toBe(409);
  expect((await DELETE(ask("DELETE", "/x"), at(first))).status).toBe(204);
  await vi.waitFor(async () => expect(await stateOf(second)).toBe("working"));
  expect(spawned).toHaveBeenCalledTimes(2);
});

it("starts a recording that waited through a restart once its screen is open", async () => {
  const id = await begin();
  await writeFile(join(home, id, "source"), video);
  // What the server before left on disk.
  const since = new Date().toISOString();
  await writeFile(join(home, id, "status.json"), JSON.stringify({ state: "waiting", since }));
  expect(spawned).not.toHaveBeenCalled();
  await podcasts.list();
  await vi.waitFor(async () => expect(await stateOf(id)).toBe("working"));
  expect(spawned).toHaveBeenCalledOnce();
});

it("waits for the edit of another editor, even one an earlier server started", async () => {
  const { spawn } = await vi.importActual<typeof ChildProcess>("node:child_process");
  const clip = join(home + "-clips", randomUUID());
  await mkdir(clip, { recursive: true });
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", clip], {
    detached: true,
    stdio: "ignore",
  });
  const working = { state: "working", step: 1, pid: other.pid, startedAt: new Date() };
  await writeFile(join(clip, "status.json"), JSON.stringify(working));
  const id = await begin();
  await put(id, 0, video);
  expect(await stateOf(id)).toBe("waiting");
  expect(spawned).not.toHaveBeenCalled();
  process.kill(-other.pid!, "SIGKILL");
  await vi.waitFor(async () => expect(await stateOf(id)).toBe("working"), { timeout: 8000 });
});

/** The processes left in the group an edit led. */
const leftIn = (pid: number) =>
  execFileSync("ps", ["-ax", "-o", "pgid="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => Number(line) === pid).length;

it("stops what a dead edit left running before trying it again", async () => {
  const id = await begin();
  await put(id, 0, video);
  const { pid } = await statusOf(id);
  await vi.waitFor(() => expect(leftIn(pid)).toBe(2));
  // The job alone is killed, as the system does when memory runs out.
  process.kill(pid, "SIGKILL");
  expect((await again(ask("POST", "/x"), at(id))).status).toBeLessThan(300);
  expect(leftIn(pid)).toBe(0);
  await vi.waitFor(async () => expect(await stateOf(id)).toBe("working"));
});

it("does not keep the next recording waiting for what a dead edit left running", async () => {
  const first = await begin();
  await put(first, 0, video);
  const { pid } = await statusOf(first);
  await vi.waitFor(() => expect(leftIn(pid)).toBe(2));
  process.kill(pid, "SIGKILL");
  const second = await begin();
  await put(second, 0, video);
  await vi.waitFor(async () => expect(await stateOf(second)).toBe("working"));
  expect(leftIn(pid)).toBe(0);
});
