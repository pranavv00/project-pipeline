import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { loadConfig } from "@studio/core";
import { studioDirectories } from "@studio/storage";
import { authorize } from "./access";

/** Next hands a route at most 10 MB of a request that passed the proxy. */
const PIECE = 8 * 1024 * 1024;
const LARGEST = 60 * 1024 ** 3;

export interface Shot {
  startMs: number;
  endMs: number;
  /** Everyone, or one seat counted from the left. */
  view: "wide" | number;
}
interface About {
  name: string;
  size: number;
  /** The file's own modified time, which with its name and size tells it from another file. */
  modified: number;
  createdAt: string;
}
type Status =
  | { state: "working"; step: number; startedAt: string; pid?: number }
  | { state: "done"; durationMs: number; shots: Shot[]; talkMs: number[] }
  | { state: "failed"; message: string };
export type Podcast = { id: string } & About & ({ state: "uploading"; received: number } | Status);

/** A refusal the person at the screen can act on. */
export class PodcastError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const root = () => resolve(process.cwd(), "../..");
const jobFile = () => join(root(), "packages/media/src/podcast/job.ts");
const home = () => studioDirectories(process.env, root()).podcastDir;

/** Why this server cannot edit podcasts, if it cannot. */
export function unavailable() {
  // Recordings sit in one folder on this computer, which a server with many customers must not do.
  if (loadConfig(process.env).surface === "hosted")
    return "The podcast editor runs on your own computer, not on the hosted Studio.";
  // Finding and stopping an edit relies on ps and process groups.
  if (process.platform === "win32") return "The podcast editor does not run on Windows yet.";
  // A packaged build can carry the job without the editor it runs.
  if (!existsSync(jobFile()) || !existsSync(join(jobFile(), "../render.ts")))
    return "This build does not include the podcast editor. Start Studio from its source folder.";
  return null;
}

/** The proxy checks every request; a route that changes something checks again, then answers. */
export async function answer(request: Request, work: () => Promise<Response>): Promise<Response> {
  const protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : "http:";
  const read = request.method === "GET" || request.method === "HEAD";
  const status = authorize(request.headers, protocol, !read);
  if (status !== 200) return Response.json({ message: "Not allowed" }, { status });
  try {
    const why = unavailable();
    if (why) throw new PodcastError(why, 503);
    return await work();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOSPC")
      return Response.json({ message: "The disk is full. Free some space." }, { status: 507 });
    if (e instanceof PodcastError)
      return Response.json({ message: e.message }, { status: e.status });
    throw e;
  }
}

/** One podcast's folder. The id is checked here, so no caller can reach another path. */
function folderOf(id: string) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
    throw new PodcastError("No such podcast", 404);
  return join(home(), id);
}

const shared = globalThis as typeof globalThis & { studioPodcasts?: Map<string, Promise<unknown>> };
const turns = (shared.studioPodcasts ??= new Map<string, Promise<unknown>>());

/** Changes to one podcast take turns, so two tabs or a double press can never cross. */
async function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(id) ?? Promise.resolve()).then(work, work);
  turns.set(id, mine);
  try {
    return await mine;
  } finally {
    if (turns.get(id) === mine) turns.delete(id);
  }
}

/**
 * The commands still running in the group this podcast's edit led. The folder must be in each one,
 * because a number alone could belong to anything by now.
 */
async function groupOf(pid: number | undefined, folder: string) {
  if (!pid) return [];
  const { stdout } = await promisify(execFile)("ps", ["-axww", "-o", "pgid=,command="], {
    maxBuffer: 1 << 26,
    // Without UTF-8, ps rewrites the letters of a folder such as podcást.
    env: { PATH: process.env.PATH, LC_ALL: "C.UTF-8" } as unknown as NodeJS.ProcessEnv,
  });
  return stdout.split("\n").filter((line) => parseInt(line, 10) === pid && line.includes(folder));
}
const isEdit = async (pid: number | undefined, folder: string) =>
  (await groupOf(pid, folder)).some((line) => line.includes(jobFile()));

/** End the edit on record and every program it started, including ones that outlived it. */
async function stop(folder: string) {
  const status = await readJson<Status>(join(folder, "status.json"));
  if (status?.state !== "working" || !status.pid) return;
  if (!(await groupOf(status.pid, folder)).length) return;
  process.kill(-status.pid, "SIGKILL");
  for (let i = 0; i < 100 && (await groupOf(status.pid, folder)).length; i++) await delay(50);
}

/** undefined when the file is not there, null when it cannot be read as JSON. */
async function readJson<T>(file: string): Promise<T | null | undefined> {
  const text = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return undefined;
    throw e;
  });
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: object) {
  await writeFile(file + ".next", JSON.stringify(value), { mode: 0o600 });
  await rename(file + ".next", file);
}

async function held(folder: string) {
  return (await stat(join(folder, "source")).catch(() => null))?.size ?? 0;
}

export async function readPodcast(id: string): Promise<Podcast> {
  const folder = folderOf(id);
  const about = await readJson<About>(join(folder, "podcast.json"));
  if (about === undefined) throw new PodcastError("No such podcast", 404);
  if (!about) {
    const message = "Studio's note about this recording is damaged. Remove it and add it again.";
    const base = { id, name: "Unknown recording", size: 0, modified: 0, createdAt: "" };
    return { ...base, state: "failed", message };
  }
  const base = { id, ...about };
  const status = await readJson<Status>(join(folder, "status.json"));
  if (status === undefined) {
    const received = await held(folder);
    if (received < about.size) return { ...base, state: "uploading", received };
    return { ...base, state: "failed", message: "The copy is complete, but no edit started." };
  }
  if (status?.state === "working" && !(await isEdit(status.pid, folder))) {
    // It may have finished between the two looks.
    const now = await readJson<Status>(join(folder, "status.json"));
    if (now && now.state !== "working") return { ...base, ...now };
    // The first moments of a run have no process number yet.
    if (!status.pid && Date.now() - +new Date(status.startedAt) < 30_000)
      return { ...base, ...status };
    return { ...base, state: "failed", message: "The edit stopped before it finished." };
  }
  return status
    ? { ...base, ...status }
    : { ...base, state: "failed", message: "Studio lost track of this edit." };
}

/** Every podcast, newest first. */
export async function listPodcasts(): Promise<Podcast[]> {
  const ids = await readdir(home()).catch(() => []);
  const found = await Promise.all(ids.map((id) => readPodcast(id).catch(() => null)));
  return found.filter((p) => p !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createPodcast(input: unknown) {
  const { name, size, modified, own } = (input ?? {}) as Record<string, unknown>;
  if (own !== true) throw new PodcastError("Say that the recording is yours first.");
  if (typeof name !== "string" || !name.trim()) throw new PodcastError("The file needs a name.");
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1)
    throw new PodcastError("The file is empty.");
  if (size > LARGEST) throw new PodcastError("The file is over 60 GB.", 413);
  await mkdir(home(), { recursive: true, mode: 0o700 });
  const disk = await statfs(home());
  // The copy, the edit and some room to work in.
  if (disk.bavail * disk.bsize < size * 2 + 1024 ** 3)
    throw new PodcastError("There is not enough free disk space for this recording.", 507);
  const id = randomUUID();
  await mkdir(folderOf(id), { mode: 0o700 });
  await writeJson(join(folderOf(id), "podcast.json"), {
    // Cutting can leave half an emoji, which no download name can carry.
    name: name.trim().slice(0, 200).toWellFormed(),
    size,
    modified: typeof modified === "number" ? modified : 0,
    createdAt: new Date().toISOString(),
  } satisfies About);
  return id;
}

/** MP4, MOV, MKV and WebM by their first bytes, so a playlist naming other files never reaches FFmpeg. */
function isVideo(head: Buffer) {
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return true;
  // The first box starts with its length in four bytes. Four characters of text mean a playlist.
  const box = head.toString("latin1", 4, 8);
  const text = /^[\s -~]{4}/.test(head.toString("latin1", 0, 4));
  return !text && ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(box);
}

/** Add the piece that starts at `from`. The last one starts the edit. Returns the bytes held. */
export function addPiece(id: string, from: number, piece: Buffer) {
  return inTurn(id, async () => {
    const podcast = await readPodcast(id);
    const folder = folderOf(id);
    if (podcast.state !== "uploading")
      throw new PodcastError("This recording is already here.", 409);
    if (from !== podcast.received) return podcast.received;
    if (!piece.length || piece.length > PIECE || from + piece.length > podcast.size)
      throw new PodcastError("That piece does not fit this recording.");
    if (from === 0 && !isVideo(piece)) {
      await rm(folder, { recursive: true, force: true });
      throw new PodcastError("This is not an MP4, MOV, MKV or WebM video.", 415);
    }
    const file = await open(join(folder, "source"), from ? "r+" : "w", 0o600);
    try {
      // One write may take only part of the piece.
      for (let done = 0; done < piece.length;)
        done += (await file.write(piece, done, piece.length - done, from + done)).bytesWritten;
      await file.sync();
    } finally {
      await file.close();
    }
    // What the disk holds decides, not what was sent.
    const received = await held(folder);
    if (received === podcast.size) await start(id);
    return received;
  });
}

/** Edit it again after a failure. */
export function retryPodcast(id: string) {
  return inTurn(id, async () => {
    const podcast = await readPodcast(id);
    if (podcast.state !== "failed")
      throw new PodcastError("Only an edit that failed can be started again.", 409);
    if (!podcast.size || (await held(folderOf(id))) !== podcast.size)
      throw new PodcastError("The recording is not complete. Remove it and add it again.", 409);
    await start(id);
  });
}

/** Start the edit and wait until its process is on record. Call it only inside a turn. */
async function start(id: string) {
  const folder = folderOf(id);
  const statusFile = join(folder, "status.json");
  await stop(folder);
  // An earlier run may have left its working files.
  for (const name of await readdir(folder))
    if (!["source", "podcast.json"].includes(name))
      await rm(join(folder, name), { recursive: true, force: true });
  const startedAt = new Date().toISOString();
  await writeJson(statusFile, { state: "working", step: 0, startedAt } satisfies Status);
  // Temporary sound and pictures stay in the podcast's folder, so removing it removes them too.
  await mkdir(join(folder, "tmp"), { mode: 0o700 });
  // The edit needs no key or address, so it gets none of this server's environment.
  const env: Record<string, string | undefined> = { TMPDIR: join(folder, "tmp") };
  for (const key of ["PATH", "HOME", "LANG", "PODCAST_MODELS"]) env[key] = process.env[key];
  // Its own process group, so removing the podcast also stops the FFmpeg it runs.
  const child = spawn(process.execPath, ["--import", "tsx", jobFile(), folder], {
    cwd: root(),
    detached: true,
    stdio: "ignore",
    env: env as NodeJS.ProcessEnv,
  });
  let over = false;
  child.once("error", () => (over = true));
  child.once("exit", () => (over = true));
  for (let i = 0; i < 600; i++) {
    const status = await readJson<Status>(statusFile);
    if (status && (status.state !== "working" || status.pid)) return;
    if (over) break;
    await delay(50);
  }
  if (child.pid && !over) process.kill(-child.pid, "SIGKILL");
  await writeJson(statusFile, {
    state: "failed",
    message: "The edit could not start.",
  } satisfies Status);
}

/** Stop its edit if one is running, then delete Studio's copy and the edit. */
export function removePodcast(id: string) {
  return inTurn(id, async () => {
    await readPodcast(id);
    const folder = folderOf(id);
    await stop(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  });
}

/** The finished edit on disk. */
export async function editedFile(id: string) {
  const podcast = await readPodcast(id);
  if (podcast.state !== "done") throw new PodcastError("The edit is not ready.", 404);
  const file = join(folderOf(id), "edit.mp4");
  return { file, size: (await stat(file)).size, name: podcast.name };
}

/** The bytes one Range header asks for: "all" when it is not one we read, null when it is past the end. */
export function rangeOf(header: string, size: number) {
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(header.trim()) ?? [];
  if (!from && !to) return "all";
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
