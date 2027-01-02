import type * as ChildProcess from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Transcript, type CutList } from "@studio/core";
import { keepHeard, wordsMark } from "@studio/workflows/clip-words";
import { DELETE, GET, POST as again, PUT } from "../src/app/api/shorts/[id]/route";
import { GET as openEdges, POST as moveEdges } from "../src/app/api/shorts/[id]/edges/route";
import { GET as openWords, POST as fixWords } from "../src/app/api/shorts/[id]/words/route";
import { POST as create } from "../src/app/api/shorts/route";
import { DAMAGED } from "../src/edits";
import { shorts, type Sentences } from "../src/shorts";
import type { Words } from "../src/words";
import { signedIn } from "./signed-in";

const cookie = signedIn();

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
const [ONE, TWO, THREE, OLD] = [
  "short-61000-90000-hinglish-auto",
  "short-1000-30000-hinglish-auto",
  "short-95000-120000-hinglish-auto",
  "short-200-9000-hinglish-chat",
];
const STAND_IN = `
  const [, folder] = process.argv.slice(1);
  const fs = require("node:fs");
  const { count, only } = JSON.parse(fs.readFileSync(folder + "/shorts.json"));
  if (only) {
    fs.writeFileSync(folder + "/n", JSON.stringify({ state: "failed", message: "Too fast to read." }));
    fs.renameSync(folder + "/n", folder + "/status.json");
    process.exit();
  }
  const made = folder + "/shorts";
  const [one, two, three] = ${JSON.stringify([ONE, TWO, THREE])};
  const again = fs.existsSync(made + "/" + one + ".mp4");
  fs.mkdirSync(made, { recursive: true });
  fs.writeFileSync(made + "/" + one + ".mp4", "0123456789");
  const moment = (id) => ({ id, title: "Why: do “people” quit?", sourceStartMs: 61000, sourceEndMs: 90000, lengthMs: 1, score: 1, reason: "It opens with a direct question." });
  fs.writeFileSync(made + "/progress.json", JSON.stringify({ recordingMs: 600000, heardMs: 600000, shorts: [
    { ...moment(two), state: "failed", message: "No." },
    { ...moment(one), state: "done", made: "chat", durationMs: 25000, sensitive: ["election"] },
    { ...moment(three), state: "waiting" },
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
  vi.stubEnv("STUDIO_CLIP_DIR", join(home, "clips"));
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
const ask = (method: string, path: string, body?: BodyInit, headers = {}) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, origin: "http://" + host, cookie, ...headers },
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
  const part = await get("short=" + ONE, { range: "bytes=2-4" });
  expect([part.status, await part.text()]).toEqual([206, "234"]);
  const whole = await get(`short=${ONE}&download`);
  expect(decodeURIComponent(whole.headers.get("content-disposition")!)).toContain(
    "2. Why do “people” quit.mp4",
  );
  expect(await whole.text()).toBe("0123456789");
  for (const query of ["short=" + TWO, "short=" + THREE, "short=../../source", "short=", ""])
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
  const short = (id: string) => ({
    ...{ id, title: id, state: "done", made: "chat", durationMs: 9000, sensitive: [] },
    ...{ sourceStartMs: 200, sourceEndMs: 9000, lengthMs: 8800, score: 1, reason: "It asks." },
  });
  await writeFile(
    join(made, "finished.json"),
    JSON.stringify({ recordingMs: 1, heardMs: 1, shorts: [short(ONE), short(OLD)] }),
  );
  await writeFile(join(made, OLD + ".mp4"), "earlier");
  const [recording] = await shorts.list();
  expect(recording!.progress!.shorts.map((s) => [s.id, s.state])).toEqual([
    [TWO, "failed"],
    [ONE, "done"],
    [THREE, "waiting"],
    [OLD, "done"],
  ]);
  const old = await GET(ask("GET", `/api/shorts/${id}?short=${OLD}`), at(id));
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

const ID = "short-0-12000-en-auto";
const spoken = (text: string) =>
  text.split(" ").map((word, i) => ({
    ...{ heard: word, roman: word, language: "en", confidence: 0.9 },
    ...{ sourceStartMs: i * 1000, sourceEndMs: i * 1000 + 900 },
    ...{ cutStartMs: i * 1000, cutEndMs: i * 1000 + 900 },
  }));
const TALK = "Why do they quit? It is hard. Ask Pranov about his own week. Then rest a bit.";

/** A finished run: one short of the first three sentences, with its words unless it is an old one. */
async function finished(words = true) {
  const id = await bring({ count: 3, language: "en" });
  const made = join(home, "shorts", id, "shorts");
  const short = {
    ...{ id: ID, title: "Why do they quit?", state: "done", made: "chat", sensitive: [] },
    ...{ sourceStartMs: 0, sourceEndMs: 13_000, lengthMs: 12_900, durationMs: 13_000 },
    ...{ score: 1, reason: "It opens with a direct question." },
  };
  const list = { recordingMs: 90_000, heardMs: 90_000, shorts: [short] };
  await writeFile(join(made, "progress.json"), JSON.stringify(list));
  await writeFile(join(made, ID + ".mp4"), "the film");
  await writeFile(join(home, "shorts", id, "status.json"), JSON.stringify({ state: "done" }));
  const rests = spoken(TALK)
    .filter((w) => /[.?]$/.test(w.heard))
    .map(({ sourceEndMs: at }) => ({ sourceStartMs: at, sourceEndMs: at + 100 }));
  await mkdir(join(made, "listen-en"));
  await writeFile(
    join(made, "listen-en", "heard.json"),
    JSON.stringify({ words: spoken(TALK), quiet: rests }),
  );
  if (words) {
    const transcript = Transcript.parse({
      ...{ schemaVersion: 1, language: "en", cutDurationMs: 13_000, gaps: [] },
      engine: { name: "fake", model: "fixture", modelSha256: null },
      words: spoken(TALK.split(" Then")[0]!),
    });
    const kept = [{ sourceStartMs: 0, sourceEndMs: 13_000, cutStartMs: 0 }] as CutList["kept"];
    await keepHeard(join(made, ID), "en", { sourceSha256: "a", kept, transcript });
    const record = { ...short, words: await wordsMark(join(made, ID), "en") };
    await writeFile(join(made, ID + ".json"), JSON.stringify(record));
  }
  spawned.mockClear();
  return id;
}
const about = `/x?short=${ID}&take=0`;
const post = (work: typeof fixWords, id: string, body: object | null, path = about) =>
  work(ask("POST", path, body ? JSON.stringify(body) : undefined), at(id));
const askedFor = async (id: string) =>
  (JSON.parse(await readFile(join(home, "shorts", id, "shorts.json"), "utf8")) as { only?: object })
    .only;

it("corrects the words of one short, and keeps its film with the reason when that fails", async () => {
  const id = await finished();
  expect((await shorts.list())[0]!.words).toEqual({ [ID]: { stale: false, lost: [] } });
  const fix = { language: "en", count: 13, changes: { 8: "Pranav" }, remember: [8] };
  for (const [body, path, status] of [
    [{ ...fix, count: 12 }, about, 409],
    [{ ...fix, language: "hi" }, about, 409],
    [fix, about.replace("take=0", "take=1"), 409],
    [{ ...fix, changes: { 8: "Pra nav" } }, about, 400],
    [fix, "/x?short=../../source&take=0", 404],
    [fix, `/x?short=${THREE}&take=0`, 404],
  ] as const)
    expect((await post(fixWords, id, body, path)).status).toBe(status);
  expect(spawned).not.toHaveBeenCalled();

  expect((await post(fixWords, id, fix)).status).toBe(204);
  expect(await askedFor(id)).toEqual({ short: ID, take: 0 });
  // Your clip reads the same list of names.
  const names = await readFile(join(home, "clips", "spellings.json"), "utf8");
  expect(JSON.parse(names)).toEqual({ pranov: "Pranav" });
  // The stand-in failed. The film before is still there, with the reason beside it.
  expect(await shorts.list()).toMatchObject([
    {
      ...{ state: "done", count: 3 },
      progress: { shorts: [{ id: ID, state: "done", problem: "Too fast to read." }] },
    },
  ]);
  expect(await (await GET(ask("GET", about), at(id))).text()).toBe("the film");
  const { lines } = (await (await openWords(ask("GET", about), at(id))).json()) as Words;
  expect(lines.flatMap((l) => l.words.map((w) => w.text))).toContain("Pranav");
});

it("moves one short by whole sentences only, within 5 to 90 seconds", async () => {
  const id = await finished();
  const near = (await (await openEdges(ask("GET", about), at(id))).json()) as Sentences;
  expect(near.sentences.map((s) => s.text)).toEqual(TALK.split(/(?<=[.?]) /));
  expect([near.first, near.last]).toEqual([0, 2]);
  /** From the start of one sentence to the end of another, counted from 0. */
  const edges = (from: number, to: number) => ({
    sourceStartMs: near.sentences[from]!.sourceStartMs,
    sourceEndMs: near.sentences[to]!.sourceEndMs,
  });
  for (const wrong of [
    edges(1, 1),
    edges(2, 0),
    { ...edges(0, 2), sourceStartMs: 1234 },
    { sourceStartMs: "0", sourceEndMs: 1 },
    {},
  ])
    expect((await post(moveEdges, id, wrong)).status).toBe(400);
  expect(spawned).not.toHaveBeenCalled();
  expect((await post(moveEdges, id, edges(1, 3))).status).toBe(204);
  expect(await askedFor(id)).toEqual({ short: ID, take: 0, edges: edges(1, 3) });
  // A whole run after it is for all of them again.
  await again(ask("POST", "/x", JSON.stringify({ count: 3, language: "en" })), at(id));
  expect(await askedFor(id)).toBeUndefined();
});

it("says that a short from before its words were kept needs making again, and makes it", async () => {
  const id = await finished(false);
  expect((await shorts.list())[0]!.words).toEqual({});
  const answer = await openWords(ask("GET", about), at(id));
  expect(answer.status).toBe(409);
  expect(((await answer.json()) as { message: string }).message).toContain("Make it again");
  expect((await post(moveEdges, id, null)).status).toBe(204);
  expect(await askedFor(id)).toEqual({ short: ID, take: 0 });
});

it("changes a short only for this site, and never while another job runs", async () => {
  const id = await finished();
  for (const work of [fixWords, moveEdges]) {
    const foreign = ask("POST", about, undefined, { origin: "https://evil.example" });
    expect((await work(foreign, at(id))).status).toBe(403);
  }
  const running = { state: "working", step: 2, startedAt: new Date().toISOString() };
  await writeFile(join(home, "shorts", id, "status.json"), JSON.stringify(running));
  // Its earlier shorts are off the list while a whole run makes others, but this one is on it.
  expect((await post(moveEdges, id, null)).status).toBe(409);
  expect(spawned).not.toHaveBeenCalled();
});

it("says that a film lacks its fixed words until it is made with them, whatever runs in between", async () => {
  const id = await finished();
  const fix = { language: "en", count: 13, changes: { 8: "Pranav" } };
  expect((await post(fixWords, id, fix)).status).toBe(204);
  const stale = async () => (await shorts.list())[0]!.words[ID]!.stale;
  expect(await stale()).toBe(true);
  // A run for something else takes the reason of the failure away, but not this.
  await again(ask("POST", "/x", JSON.stringify({ count: 3, language: "en" })), at(id));
  const made = join(home, "shorts", id, "shorts");
  const record = JSON.parse(await readFile(join(made, ID + ".json"), "utf8")) as object;
  await writeFile(
    join(made, "progress.json"),
    JSON.stringify({ recordingMs: 90_000, heardMs: 90_000, shorts: [record] }),
  );
  expect((await shorts.list())[0]!.progress!.shorts[0]).not.toHaveProperty("problem");
  expect(await stale()).toBe(true);
  // It can be made again without another change.
  expect((await post(moveEdges, id, null)).status).toBe(204);
  expect(await askedFor(id)).toEqual({ short: ID, take: 0 });
  const words = await wordsMark(join(made, ID), "en");
  await writeFile(join(made, ID + ".json"), JSON.stringify({ ...record, words }));
  expect(await stale()).toBe(false);
});

it("does not call a new film the one from before when it stopped just after making it", async () => {
  const id = await finished();
  await post(moveEdges, id, null);
  const problem = async () => {
    const [recording] = await shorts.list();
    expect(recording!.state).toBe("done");
    return (recording!.progress!.shorts[0] as { problem?: string }).problem;
  };
  expect(await problem()).toBe("Too fast to read.");
  const file = join(home, "shorts", id, "shorts", ID + ".json");
  const record = JSON.parse(await readFile(file, "utf8")) as object;
  await writeFile(file, JSON.stringify({ ...record, take: 1 }));
  expect(await problem()).toBeUndefined();
});

it("shows a list of shorts of the wrong shape as damaged, and never joins a bad id to a path", async () => {
  const about = { name: "a.mp4", size: 10, modified: 0, createdAt: "2026-12-31" };
  const folder = async (progress: string | null, status = '{"state":"done"}') => {
    const id = randomUUID();
    await mkdir(join(home, "shorts", id, "shorts"), { recursive: true });
    await writeFile(join(home, "shorts", id, "shorts.json"), JSON.stringify(about));
    await writeFile(join(home, "shorts", id, "status.json"), status);
    await writeFile(join(home, "shorts", id, "source"), "0123456789");
    if (progress !== null)
      await writeFile(join(home, "shorts", id, "shorts", "progress.json"), progress);
    return id;
  };
  const moment = {
    title: "t",
    sourceStartMs: 0,
    sourceEndMs: 1,
    lengthMs: 1,
    score: 1,
    reason: "r",
  };
  const done = { state: "done", made: "chat", durationMs: 1, sensitive: [] };
  const good = await folder(null, '{"state":"failed","message":"Good"}');
  const bad = [];
  for (const progress of [
    '{"shorts":[{"sta',
    "{}",
    "null",
    "[]",
    '{"shorts":5}',
    '{"shorts":[null]}',
    JSON.stringify({ recordingMs: 1, heardMs: 1, shorts: [{ state: "done", id: ONE }] }),
    JSON.stringify({
      ...{ recordingMs: 1, heardMs: 1 },
      shorts: [{ ...moment, ...done, id: "../../../../etc/passwd" }],
    }),
  ])
    bad.push(await folder(progress));
  const listed = await shorts.list();
  expect(listed.find((r) => r.id === good)).toMatchObject({ state: "failed", message: "Good" });
  for (const id of bad) {
    const item = listed.find((r) => r.id === id);
    expect(item, id).toMatchObject({ state: "failed", message: DAMAGED, progress: null });
    const film = await GET(ask("GET", `/api/shorts/${id}?short=../../../../etc/passwd`), at(id));
    expect(film.status).toBe(404);
    expect((await DELETE(ask("DELETE", `/api/shorts/${id}`), at(id))).status).toBe(204);
  }
});
