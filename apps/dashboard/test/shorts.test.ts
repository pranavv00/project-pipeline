import type * as ChildProcess from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DELETE, GET, POST as again, PUT } from "../src/app/api/shorts/[id]/route";
import { POST as create } from "../src/app/api/shorts/route";
import { shorts } from "../src/shorts";

// The copy, stopping and removing are the podcast's, tested there. Making the shorts is tested in
// @studio/workflows. Here a stand-in finishes one short, fails one and is stopped before the third.
const spawned = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => {
  const real = await load<typeof ChildProcess>();
  return {
    ...real,
    spawn: (node: string, args: string[], options: object) => {
      spawned(args, options);
      return real.spawn(node, ["-e", STAND_IN, ...args.slice(2)], options);
    },
  };
});
const STAND_IN = `
  const [, folder] = process.argv.slice(1);
  const fs = require("node:fs");
  const { count } = JSON.parse(fs.readFileSync(folder + "/shorts.json"));
  const made = folder + "/shorts";
  const again = fs.existsSync(made + "/one.mp4");
  fs.mkdirSync(made, { recursive: true });
  fs.writeFileSync(made + "/one.mp4", "0123456789");
  const moment = (id) => ({ id, title: "Why: do “people” quit?", sourceStartMs: 61000, sourceEndMs: 90000, lengthMs: 1, score: 1, reason: "It opens with a direct question." });
  fs.writeFileSync(made + "/progress.json", JSON.stringify({ recordingMs: 600000, heardMs: 600000, shorts: [
    { ...moment("two"), state: "failed", message: "No." },
    { ...moment("one"), state: "done", made: "chat", durationMs: 25000, sensitive: ["election"] },
    { ...moment("three"), state: "waiting" },
  ].slice(0, count) }));
  const status = again ? { state: "done" } : { state: "failed", message: "The edit stopped before it finished." };
  fs.writeFileSync(folder + "/n", JSON.stringify(status));
  fs.renameSync(folder + "/n", folder + "/status.json");
`;

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "shorts-"));
  await writeFile(join(home, "model.bin"), "");
  vi.stubEnv("WHISPER_MODEL", join(home, "model.bin"));
  vi.stubEnv("STUDIO_SHORTS_DIR", join(home, "shorts"));
  vi.stubEnv("PORT", "3210");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "");
  vi.stubEnv("STUDIO_SURFACE", "desktop");
  vi.stubEnv("ANTHROPIC_API_KEY", "secret");
  vi.spyOn(process, "cwd").mockReturnValue(join(import.meta.dirname, ".."));
  spawned.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(home, { recursive: true, force: true });
});

const host = "localhost:3210";
const ask = (method: string, path: string, body?: BodyInit, headers = {}) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, origin: "http://" + host, ...headers },
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42 a long talk")]);

const begin = (choices: object) =>
  create(
    ask(
      "POST",
      "/api/shorts",
      JSON.stringify({ name: "talk.mov", size: video.length, own: true, ...choices }),
    ),
  );
async function bring(choices = {}) {
  const { id } = (await (await begin(choices)).json()) as { id: string };
  await PUT(ask("PUT", `/api/shorts/${id}?from=0`, new Uint8Array(video)), at(id));
  return id;
}

it("starts with the choices made and lists every short with how it is going", async () => {
  const id = await bring({ language: "en", count: 3, lengthSec: 30, look: "chat" });
  expect(await shorts.list()).toMatchObject([
    {
      ...{ id, name: "talk.mov", language: "en", count: 3, lengthSec: 30, look: "chat" },
      state: "failed",
      progress: {
        shorts: [{ state: "failed", message: "No." }, { state: "done" }, { state: "waiting" }],
      },
    },
  ]);
  const [args, { env }] = spawned.mock.calls[0] as [string[], { env: Record<string, string> }];
  expect(args[2]).toMatch(/packages\/workflows\/src\/shorts\/job\.ts$/);
  expect(env).toMatchObject({ WHISPER_MODEL: join(home, "model.bin") });
  expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
});

it("plays and downloads a finished short while others are not, and nothing else", async () => {
  const id = await bring({ count: 3 });
  const get = (query: string, headers = {}) =>
    GET(ask("GET", `/api/shorts/${id}?${query}`, undefined, headers), at(id));
  const part = await get("short=one", { range: "bytes=2-4" });
  expect([part.status, await part.text()]).toEqual([206, "234"]);
  const whole = await get("short=one&download");
  expect(decodeURIComponent(whole.headers.get("content-disposition")!)).toContain(
    "2. Why do “people” quit.mp4",
  );
  expect(await whole.text()).toBe("0123456789");
  for (const query of ["short=two", "short=three", "short=../../source", "short=", ""])
    expect((await get(query)).status).toBe(404);
});

it("keeps what was made when it is started again, and takes new choices", async () => {
  const id = await bring({ count: 3 });
  const more = (choices?: object) =>
    again(ask("POST", "/x", choices && JSON.stringify(choices)), at(id));
  // The stand-in only finishes when its earlier short is still there.
  expect((await more()).status).toBe(204);
  expect(await shorts.list()).toMatchObject([{ state: "done", count: 3 }]);
  expect((await more({ count: 10, lengthSec: 90, language: "hi" })).status).toBe(204);
  expect(await shorts.list()).toMatchObject([
    { state: "done", count: 10, lengthSec: 90, language: "hi", look: null },
  ]);
  expect(await readFile(join(home, "shorts", id, "source"))).toEqual(video);
});

it("still lists and plays the shorts of the run before when the next one fails", async () => {
  const id = await bring({ count: 3 });
  const made = join(home, "shorts", id, "shorts");
  const short = (name: string) => ({ id: name, title: name, state: "done", sensitive: [] });
  await writeFile(
    join(made, "finished.json"),
    JSON.stringify({ recordingMs: 1, heardMs: 1, shorts: [short("one"), short("old")] }),
  );
  await writeFile(join(made, "old.mp4"), "earlier");
  const [recording] = await shorts.list();
  expect(recording!.progress!.shorts.map((s) => [s.id, s.state])).toEqual([
    ["two", "failed"],
    ["one", "done"],
    ["three", "waiting"],
    ["old", "done"],
  ]);
  const old = await GET(ask("GET", `/api/shorts/${id}?short=old`), at(id));
  expect(await old.text()).toBe("earlier");
});

it("refuses choices it does not offer and a recording nobody says is theirs", async () => {
  for (const wrong of [
    { count: 50 },
    { count: "3" },
    { lengthSec: 600 },
    { look: "billboard" },
    { language: "fr" },
    { own: false },
  ])
    expect((await begin(wrong)).status).toBe(400);
  expect(await shorts.list()).toEqual([]);
});

it("removes the recording with its shorts, and only for this site", async () => {
  const id = await bring();
  const foreign = ask("DELETE", "/x", undefined, { origin: "https://evil.example" });
  expect((await DELETE(foreign, at(id))).status).toBe(403);
  expect((await DELETE(ask("DELETE", "/x"), at(id))).status).toBe(204);
  expect(await readdir(join(home, "shorts"))).toEqual([]);
});

it("says what is missing instead of taking a recording it cannot hear", async () => {
  vi.stubEnv("STUDIO_SURFACE", "hosted");
  expect(shorts.unavailable()).toContain("your own computer");
  expect((await begin({})).status).toBe(503);
});
