import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, readdir, rm, stat, statfs, writeFile } from "node:fs/promises";
import { uptime } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig } from "@studio/core";
import { studioDirectories } from "@studio/storage";
import { authorize } from "./access";

/** Next hands a route at most 10 MB of a request that passed the proxy. */
export const PIECE = 8 * 1024 * 1024;
const LARGEST = 60 * 1024 ** 3;

export interface Shot {
  startMs: number;
  endMs: number;
  /** Everyone, or one seat counted from the left. */
  view: "wide" | number;
}
type Status =
  | { state: "working"; step: number; startedAt: string; pid?: number }
  | { state: "done"; durationMs: number; shots: Shot[]; talkMs: number[] }
  | { state: "failed"; message: string };
export type Podcast = { id: string; name: string; size: number; createdAt: string } & (
  | { state: "uploading"; received: number }
  | Exclude<Status, { state: "working" }>
  | { state: "working"; step: number; startedAt: string }
);

/** A refusal the person at the screen can act on. */
export class PodcastError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const root = resolve(process.cwd(), "../..");
const job = join(root, "packages/media/src/podcast/job.ts");
const home = () => studioDirectories(process.env, root).podcastDir;
const shared = globalThis as typeof globalThis & { studioPodcasts?: Map<string, ChildProcess> };
const running = (shared.studioPodcasts ??= new Map<string, ChildProcess>());

/** Why this server cannot edit podcasts, if it cannot. */
export function unavailable() {
  // Recordings sit in one folder on this computer, which a server with many customers must not do.
  if (loadConfig(process.env).surface === "hosted")
    return "The podcast editor runs on your own computer, not on the hosted Studio.";
  if (!existsSync(job))
    return "This build does not include the podcast editor. Start Studio from its source folder.";
  return null;
}

/** The proxy checks every request; a route that changes something checks again, then answers. */
export async function answer(request: Request, work: () => Promise<Response>): Promise<Response> {
  const protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : "http:";
  const status = authorize(request.headers, protocol, request.method !== "GET");
  if (status !== 200) return Response.json({ message: "Not allowed" }, { status });
  try {
    const why = unavailable();
    if (why) throw new PodcastError(why, 503);
    return await work();
  } catch (e) {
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

/** False once the process is gone, or the computer restarted since and its number means nothing. */
function alive({ pid, startedAt }: { pid?: number; startedAt: string }) {
  const started = +new Date(startedAt);
  if (started < Date.now() - uptime() * 1000) return false;
  if (!pid) return Date.now() - started < 30_000;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const json = async (file: string) =>
  JSON.parse(await readFile(file, "utf8").catch(() => "null")) as unknown;

export async function readPodcast(id: string): Promise<Podcast> {
  const folder = folderOf(id);
  const about = (await json(join(folder, "podcast.json"))) as Pick<
    Podcast,
    "name" | "size" | "createdAt"
  > | null;
  if (!about) throw new PodcastError("No such podcast", 404);
  const base = { id, ...about };
  const status = (await json(join(folder, "status.json"))) as Status | null;
  if (!status) {
    const received = (await stat(join(folder, "source")).catch(() => null))?.size ?? 0;
    return { ...base, state: "uploading", received };
  }
  if (status.state !== "working") return { ...base, ...status };
  if (!alive(status))
    return { ...base, state: "failed", message: "The edit stopped before it finished." };
  return { ...base, state: "working", step: status.step, startedAt: status.startedAt };
}

/** Every podcast, newest first. */
export async function listPodcasts(): Promise<Podcast[]> {
  const ids = await readdir(home()).catch(() => []);
  const found = await Promise.all(ids.map((id) => readPodcast(id).catch(() => null)));
  return found.filter((p) => p !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createPodcast(input: unknown) {
  const { name, size, own } = (input ?? {}) as Record<string, unknown>;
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
  await writeFile(
    join(folderOf(id), "podcast.json"),
    JSON.stringify({ name: name.trim().slice(0, 200), size, createdAt: new Date().toISOString() }),
  );
  return id;
}

/** MP4, MOV, MKV and WebM by their first bytes, so a playlist naming other files never reaches FFmpeg. */
function isVideo(head: Buffer) {
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return true;
  return ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(head.toString("latin1", 4, 8));
}

/** Add the piece that starts at `from`. The last one starts the edit. Returns the bytes held. */
export async function addPiece(id: string, from: number, piece: Buffer) {
  const podcast = await readPodcast(id);
  if (podcast.state !== "uploading") throw new PodcastError("This recording is already here.", 409);
  if (from !== podcast.received) return podcast.received;
  if (!piece.length || piece.length > PIECE || from + piece.length > podcast.size)
    throw new PodcastError("That piece does not fit this recording.");
  if (from === 0 && !isVideo(piece))
    throw new PodcastError("This is not an MP4, MOV, MKV or WebM video.", 415);
  const file = await open(join(folderOf(id), "source"), from ? "r+" : "w", 0o600);
  try {
    await file.write(piece, 0, piece.length, from);
  } finally {
    await file.close();
  }
  const received = from + piece.length;
  if (received === podcast.size) await start(id);
  return received;
}

/** Edit it again after a failure. */
export async function retryPodcast(id: string) {
  if ((await readPodcast(id)).state !== "failed")
    throw new PodcastError("Only an edit that failed can be started again.", 409);
  await rm(join(folderOf(id), "status.json"), { force: true });
  await start(id);
}

async function start(id: string) {
  const folder = folderOf(id);
  const first: Status = { state: "working", step: 0, startedAt: new Date().toISOString() };
  try {
    // Whoever creates the status owns the run, so two requests can never start two edits.
    await writeFile(join(folder, "status.json"), JSON.stringify(first), { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return;
    throw e;
  }
  // The edit needs no key or address, so it gets none of this server's environment.
  const env: Record<string, string | undefined> = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "LANG", "PODCAST_MODELS"])
    env[key] = process.env[key];
  // Its own process group, so removing the podcast also stops the FFmpeg it runs.
  const child = spawn(process.execPath, ["--import", "tsx", job, folder], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    env: env as NodeJS.ProcessEnv,
  });
  running.set(id, child);
  child.once("error", () => running.delete(id));
  child.once("exit", () => running.delete(id));
}

/** Stop its edit if one is running, then delete Studio's copy and the edit. */
export async function removePodcast(id: string) {
  const podcast = await readPodcast(id);
  const child = running.get(id);
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const gone = once(child, "exit");
    process.kill(-child.pid, "SIGKILL");
    await gone;
  } else if (podcast.state === "working")
    throw new PodcastError("It is still being edited. Remove it once that ends.", 409);
  await rm(folderOf(id), { recursive: true, force: true });
}

/** The finished edit on disk. */
export async function editedFile(id: string) {
  const podcast = await readPodcast(id);
  if (podcast.state !== "done") throw new PodcastError("The edit is not ready.", 404);
  const file = join(folderOf(id), "edit.mp4");
  return { file, size: (await stat(file)).size, name: podcast.name };
}

/** The bytes a Range header asks for, or null when it names none this file has. */
export function rangeOf(header: string, size: number) {
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(header.trim()) ?? [];
  if (!from && !to) return null;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
