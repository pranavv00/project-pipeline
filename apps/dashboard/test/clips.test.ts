import type * as ChildProcess from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Transcript, type CutList } from "@studio/core";
import { keepHeard, wordsMark } from "@studio/workflows/clip-words";
import { GET as play, POST as again, PUT } from "../src/app/api/clip/[id]/route";
import { POST as create } from "../src/app/api/clip/route";
import { GET as openWords, POST as fixWords } from "../src/app/api/clip/[id]/words/route";
import {
  DELETE as stopModel,
  GET as readSetup,
  POST as fetchModel,
} from "../src/app/api/clip/setup/route";
import { clips, hasWords, isStale } from "../src/clips";
import type { Setup } from "../src/speech";
import type { Words } from "../src/words";
import { signedIn } from "./signed-in";

const cookie = signedIn();

// The copy, stopping and removing are the podcast's, tested there. The edit is tested in
// @studio/workflows. Here a stand-in finishes at once.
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
// A model of 100 kB in place of 1.6 GB.
const MODEL = vi.hoisted(() => Buffer.alloc(100_000, "speech"));
vi.mock("../../../packages/media/src/transcribe/model", async () => {
  const { createHash } = await import("node:crypto");
  return {
    MODEL_NAME: "ggml-large-v3-turbo.bin",
    MODEL_BYTES: MODEL.length,
    MODEL_SHA256: createHash("sha256").update(MODEL).digest("hex"),
    MODEL_URL: "http://127.0.0.1:9/never",
  };
});
const STAND_IN = `
  const [, folder] = process.argv.slice(1);
  const fs = require("node:fs");
  const { look } = JSON.parse(fs.readFileSync(folder + "/clip.json"));
  const failed = { state: "failed", message: "Too fast to read." };
  if (look !== "chat") fs.writeFileSync(folder + "/edit.mp4", String(look));
  fs.writeFileSync(folder + "/n", JSON.stringify(look === "chat" ? failed : { state: "done", made: look ?? "data", durationMs: 1, removedMs: 0, sensitive: [] }));
  fs.renameSync(folder + "/n", folder + "/status.json");
`;

let home: string;
async function program(name: string) {
  await writeFile(join(home, "bin", name), "");
  await chmod(join(home, "bin", name), 0o755);
}
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "clips-"));
  await writeFile(join(home, "model.bin"), "");
  await mkdir(join(home, "bin"));
  for (const name of ["ffmpeg", "ffprobe", "whisper-cli"]) await program(name);
  vi.stubEnv("PATH", join(home, "bin") + delimiter + process.env.PATH);
  vi.stubEnv("STUDIO_MODEL_DIR", join(home, "models"));
  vi.stubEnv("WHISPER_MODEL", join(home, "model.bin"));
  vi.stubEnv("STUDIO_CLIP_DIR", join(home, "clips"));
  vi.stubEnv("STUDIO_SHORTS_DIR", join(home, "shorts"));
  vi.stubEnv("STUDIO_PODCAST_DIR", join(home, "podcasts"));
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
const ask = (method: string, path: string, body?: BodyInit) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, origin: "http://" + host, cookie },
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.concat([Buffer.from("\0\0\0\x18ftypisom"), Buffer.alloc(88, 7)]);
const begin = (choices: object) =>
  create(
    ask(
      "POST",
      "/api/clip",
      JSON.stringify({ name: "me.mov", size: video.length, own: true, ...choices }),
    ),
  );

it("edits a clip in the look asked for, then again in another", async () => {
  const { id } = (await (await begin({ look: "tape", language: "en" })).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  expect(await clips.list()).toMatchObject([
    { id, name: "me.mov", language: "en", state: "done", made: "tape" },
  ]);
  const remake = (look: string) =>
    again(ask("POST", "/x", JSON.stringify({ look, language: "hi" })), at(id));
  expect((await remake("nonsense")).status).toBe(400);
  expect((await remake("kinetic")).status).toBe(204);
  expect(await clips.list()).toMatchObject([{ language: "hi", state: "done", made: "kinetic" }]);
  expect(await readFile(join(home, "clips", id, "source"))).toEqual(video);
  expect(spawned).toHaveBeenCalledTimes(2);
  const { env } = spawned.mock.calls[0]![1] as { env: Record<string, string> };
  expect(env).toMatchObject({ WHISPER_MODEL: join(home, "model.bin") });
  expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
});

it("runs the desktop app's own code and keeps the clips in the data folder", async () => {
  vi.spyOn(process, "cwd").mockReturnValue(join(home, "apps/dashboard"));
  vi.stubEnv("STUDIO_CLIP_DIR", undefined);
  expect(clips.unavailable()).toContain("does not include the clip editor");
  const code = join(import.meta.dirname, "../../..");
  vi.stubEnv("STUDIO_CODE_DIR", code);
  vi.stubEnv("REMOTION_BROWSER_EXECUTABLE", "/Studio.app/chrome");
  expect(clips.unavailable()).toBeNull();
  const { id } = (await (await begin({ look: "tape", language: "en" })).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  expect(await clips.list()).toMatchObject([{ id, state: "done" }]);
  const [args, options] = spawned.mock.calls[0]! as [string[], object];
  expect(existsSync(fileURLToPath(args[1]!))).toBe(true);
  expect(args.slice(2)).toEqual([
    join(code, "packages/workflows/src/footage/job.ts"),
    join(home, ".studio/clips", id),
  ]);
  expect(options).toMatchObject({
    cwd: home,
    env: { REMOTION_BROWSER_EXECUTABLE: "/Studio.app/chrome" },
  });
});

it("keeps the film it has when making it again fails", async () => {
  const { id } = (await (await begin({ look: "tape", language: "en" })).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  const remake = (look: string) =>
    again(ask("POST", "/x", JSON.stringify({ look, language: "hi" })), at(id));
  const film = async () => (await play(ask("GET", "/api/clip/" + id), at(id))).text();
  // Failing twice must not lose it either.
  for (let i = 0; i < 2; i++) {
    expect((await remake("chat")).status).toBe(204);
    expect(await clips.list()).toMatchObject([
      { state: "done", made: "tape", look: "tape", language: "en", problem: "Too fast to read." },
    ]);
    expect(await film()).toBe("tape");
  }
  await remake("kinetic");
  const [now] = await clips.list();
  expect(now).toMatchObject({ state: "done", made: "kinetic" });
  expect(now).not.toHaveProperty("problem");
  expect(await film()).toBe("kinetic");
});

it("refuses a look or a language it does not know before copying anything", async () => {
  expect((await begin({ look: "billboard" })).status).toBe(400);
  expect((await begin({ language: "fr" })).status).toBe(400);
  expect(await clips.list()).toEqual([]);
});

/** A finished clip whose words were heard, as the edit leaves them. */
async function finished() {
  const { id } = (await (await begin({ language: "en" })).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  const transcript = Transcript.parse({
    schemaVersion: 1,
    engine: { name: "fake", model: "fixture", modelSha256: null },
    language: "en",
    cutDurationMs: 1500,
    words: ["I", "am", "Pranov."].map((word, i) => ({
      heard: word,
      roman: word,
      language: "en",
      sourceStartMs: i * 500,
      sourceEndMs: i * 500 + 400,
      cutStartMs: i * 500,
      cutEndMs: i * 500 + 400,
      confidence: 0.6,
    })),
    gaps: [],
  });
  const kept = [{ sourceStartMs: 0, sourceEndMs: 1500, cutStartMs: 0 }] as CutList["kept"];
  await keepHeard(clips.folderOf(id), "en", { sourceSha256: "a", kept, transcript });
  return id;
}
const fix = (id: string, changes: object, more: object = {}) =>
  fixWords(
    ask("POST", "/x", JSON.stringify({ language: "en", count: 3, changes, ...more })),
    at(id),
  );
const wordsOf = async (id: string) => {
  const answer = (await (await openWords(ask("GET", "/x"), at(id))).json()) as Words;
  return answer.lines.flatMap((l) => l.words.map((w) => w.before + w.text + w.after)).join(" ");
};

it("makes the film again with corrected words, and keeps them through another look", async () => {
  const id = await finished();
  expect(await wordsOf(id)).toBe("I am Pranov.");
  expect((await fix(id, { 2: "Pranav." }, { remember: [2] })).status).toBe(204);
  expect(spawned).toHaveBeenCalledTimes(2);
  // Studio chose the look, so the film stays in it and the choice stays Studio's.
  expect(await clips.read(id)).toMatchObject({ state: "done", look: null, keep: "data" });
  expect(JSON.parse(await readFile(join(home, "clips", "spellings.json"), "utf8"))).toEqual({
    pranov: "Pranav",
  });
  await again(ask("POST", "/x", JSON.stringify({ look: "tape", language: "en" })), at(id));
  expect(await wordsOf(id)).toBe("I am Pranav.");
  // A tab opened before that sends only its own change.
  await fix(id, { 0: "We" });
  expect(await wordsOf(id)).toBe("We am Pranav.");
  expect(await clips.list()).toHaveLength(1);
});

it("says that the film lacks its fixed words while making it again fails", async () => {
  const id = await finished();
  // Its look now fails in the stand-in, and the film was made with the words as they are.
  const folder = clips.folderOf(id);
  const change = async (name: string, more: object) => {
    const file = join(folder, name);
    const before = JSON.parse(await readFile(file, "utf8")) as object;
    await writeFile(file, JSON.stringify({ ...before, ...more }));
  };
  await change("status.json", { words: await wordsMark(folder, "en") });
  await change("clip.json", { look: "chat" });
  expect(await isStale(await clips.read(id))).toBe(false);
  expect((await fix(id, { 2: "Pranav." })).status).toBe(204);
  expect(await clips.read(id)).toMatchObject({ state: "done", problem: "Too fast to read." });
  expect(await isStale(await clips.read(id))).toBe(true);
});

it("refuses words that do not fit the clip, and starts no edit", async () => {
  const id = await finished();
  expect((await fix(id, {}, { count: 2 })).status).toBe(409);
  expect((await fix(id, { 2: "Pra nav" })).status).toBe(400);
  expect((await fix(id, { 2: "Pranav." }, { language: "hi" })).status).toBe(409);
  expect((await fix(id, { 2: "Pranav." }, { remember: "all" })).status).toBe(400);
  const unfit = await fix(id, { 2: "Pra\u0000nav" }, { remember: [2] });
  expect(unfit.status).toBe(400);
  expect(((await unfit.json()) as { message: string }).message).toMatch(/control characters/);
  expect(existsSync(join(home, "clips", "spellings.json"))).toBe(false);
  expect(await wordsOf(id)).toBe("I am Pranov.");
  expect(spawned).toHaveBeenCalledTimes(1);
});

it("says that words sent while the clip is made again were not saved, and has no film yet", async () => {
  const id = await finished();
  const startedAt = new Date().toISOString();
  const status = join(clips.folderOf(id), "status.json");
  await writeFile(status, JSON.stringify({ state: "working", step: 1, startedAt }));
  const late = await fix(id, { 2: "Pranav." }, { remember: [2] });
  expect(late.status).toBe(409);
  expect(((await late.json()) as { message: string }).message).toContain(
    "nothing you sent was saved",
  );
  expect(await wordsOf(id)).toBe("I am Pranov.");
  expect((await play(ask("GET", "/x"), at(id))).status).toBe(404);
  // Made again or removed between the look at its record and the look at its film.
  await writeFile(
    status,
    JSON.stringify({ state: "done", made: "data", durationMs: 1, removedMs: 0, sensitive: [] }),
  );
  await rm(join(clips.folderOf(id), "edit.mp4"));
  expect((await play(ask("GET", "/x"), at(id))).status).toBe(404);
});

it("says what a clip from before the words were kept needs", async () => {
  const { id } = (await (await begin({})).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  expect(hasWords(await clips.read(id))).toBe(false);
  const answer = await openWords(ask("GET", "/x"), at(id));
  expect(answer.status).toBe(409);
  expect(((await answer.json()) as { message: string }).message).toContain("once more");
});

const setupNow = async () => (await (await readSetup(ask("GET", "/x"))).json()) as Setup;
async function modelServer(answer: Parameters<typeof createServer>[1]) {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("STUDIO_MODEL_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/m`);
  return server;
}

it("downloads the speech model, stops, carries on, and becomes the editor", async () => {
  vi.stubEnv("WHISPER_MODEL", "");
  vi.stubEnv("HOME", home);
  let whole = false;
  const server = await modelServer((req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
    res.writeHead(from ? 206 : 200, {
      ...(from && { "Content-Range": `bytes ${from}-${MODEL.length - 1}/${MODEL.length}` }),
    });
    if (whole) res.end(MODEL.subarray(from));
    else res.write(MODEL.subarray(0, 40_000));
  });
  try {
    expect((await begin({})).status).toBe(503);
    expect((await setupNow()).model).toEqual({ state: "missing", bytes: 0 });
    await fetchModel(ask("POST", "/x"));
    await vi.waitFor(async () =>
      expect((await setupNow()).model).toEqual({ state: "downloading", bytes: 40_000 }),
    );
    const stopped = (await (await stopModel(ask("DELETE", "/x"))).json()) as Setup;
    expect(stopped.model).toEqual({ state: "missing", bytes: 40_000 });
    expect(clips.unavailable()).toContain("not set up");
    whole = true;
    await fetchModel(ask("POST", "/x"));
    await vi.waitFor(async () => expect((await setupNow()).model).toEqual({ state: "ready" }));
    expect(await readdir(join(home, "models"))).toEqual(["ggml-large-v3-turbo.bin"]);
    expect(clips.unavailable()).toBeNull();
    expect((await begin({})).status).toBe(200);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

it("names the programs that are missing and how to install them", async () => {
  vi.stubEnv("PATH", join(home, "bin"));
  await rm(join(home, "bin", "whisper-cli"));
  await chmod(join(home, "bin", "ffprobe"), 0o644);
  const { model, tools } = await setupNow();
  expect(model).toEqual({ state: "ready" });
  expect(tools.map((t) => t.command)).toEqual([
    process.platform === "darwin" ? "brew install ffmpeg" : "sudo apt install ffmpeg",
    "brew install whisper-cpp",
  ]);
  expect((await begin({})).status).toBe(503);
});

it("refuses words and setup without access, from another site, and on the hosted surface", async () => {
  const id = await finished();
  const calls = [
    (r: Request) => openWords(r, at(id)),
    (r: Request) => fixWords(r, at(id)),
    readSetup,
    fetchModel,
    stopModel,
  ];
  const methods = ["GET", "POST", "GET", "POST", "DELETE"];
  const from = (method: string, headers: object) =>
    new Request("http://" + host + "/x", { method, headers: { host, ...headers } });
  for (const [i, call] of calls.entries()) {
    const method = methods[i]!;
    expect((await call(from(method, { host: "evil.example" }))).status).toBe(403);
    if (method !== "GET")
      expect((await call(from(method, { origin: "http://evil.example" }))).status).toBe(403);
  }
  for (const passphrase of ["a long passphrase", ""]) {
    vi.stubEnv("DASHBOARD_PASSPHRASE", passphrase);
    for (const [i, call] of calls.entries())
      expect((await call(from(methods[i]!, { origin: "http://" + host }))).status).toBe(401);
  }
  vi.stubEnv("STUDIO_SURFACE", "hosted");
  for (const [i, call] of calls.entries())
    expect((await call(ask(methods[i]!, "/x"))).status).toBe(503);
  expect(spawned).toHaveBeenCalledTimes(1);
});
