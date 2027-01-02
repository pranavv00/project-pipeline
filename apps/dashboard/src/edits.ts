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
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { loadConfig } from "@studio/core";
import { studioDirectories } from "@studio/storage";
import { z } from "zod";
import { authorize } from "./access";
import { sendFilm } from "./range";

/** Next hands a route at most 10 MB of a request that passed the proxy. */
const PIECE = 8 * 1024 * 1024;
const LARGEST = 60 * 1024 ** 3;

const Source = z.object({
  name: z.string(),
  size: z.int().min(0),
  /** The file's own modified time, which with its name and size tells it from another file. */
  modified: z.number(),
  createdAt: z.string(),
});
type Source = z.infer<typeof Source>;
type Status<Done> =
  /** In line behind the edit that runs now. One edit at a time fits in this computer's memory. */
  | { state: "waiting"; since: string }
  | { state: "working"; step: number; startedAt: string; pid?: number }
  /** `problem` is why the last try at making it again failed. The film here is the one before it. */
  | ({ state: "done"; problem?: string } & Done)
  | { state: "failed"; message: string };
/** One recording and its edit: what was asked for, then where the edit is. */
export type Edit<Asked, Done> = { id: string } & Source &
  Asked &
  ({ state: "uploading"; received: number } | Status<Done>);

/** The film an edit made again would replace, and what was asked for it. It returns if that fails. */
const LAST = { film: "last.mp4", note: "last.json" };
interface Last<Asked, Done> {
  about: Source & Asked;
  status: { state: "done" } & Done;
}

/** Said of a recording whose notes Studio cannot read. It can still be removed. */
export const DAMAGED = "Studio's note about this recording is damaged. Remove it and add it again.";

/** The process group to stop. Below 2, a group is every process this user may signal. */
const Running = z.object({ state: z.literal("working"), pid: z.int().min(2) });

type Noun = "podcast" | "clip" | "shorts";

/** One of the editors that runs on this computer. */
interface Editor<Asked, Done> {
  /** Its one word, which also names each recording's record: podcast.json. */
  noun: Noun;
  /** The program that edits one folder, from Studio's root, and another file it cannot run without. */
  job: string;
  needs: string;
  home: () => string;
  /** What the program needs from this server's environment. It gets nothing else. */
  env: () => Record<string, string | undefined>;
  /** What the operator may choose, checked. It answers with the usual choices for {}. */
  asked: (input: Record<string, unknown>) => Asked;
  /** What a finished edit says about itself in status.json. */
  done: z.ZodType<Done>;
  /** What is missing from this computer, in words. */
  missing?: () => string | null;
  /** True when a finished edit can be made again with other choices. */
  remakes?: boolean;
  /** Names in a recording's folder that outlive an edit made again. */
  keeps?: string[];
}

/** A refusal the person at the screen can act on. */
export class EditError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Where Studio keeps what it makes. */
export const root = () => resolve(process.cwd(), "../..");
/** Where Studio's own code is. The desktop app's is inside the app, where nothing may be written. */
const code = () => process.env.STUDIO_CODE_DIR || root();
export const directories = () => studioDirectories(process.env, root());

const shared = globalThis as typeof globalThis & {
  studioEdits?: Map<string, Promise<unknown>>;
  studioQueue?: Queue;
};
const turns = (shared.studioEdits ??= new Map<string, Promise<unknown>>());

/**
 * One edit runs at a time across Your clip, Shorts and Podcast: one 11-second clip alone takes
 * about 2.5 GB. The others wait on disk, so the line survives a restart, and removing one takes
 * it out of the line. Each editor joins when this server first loads it.
 */
interface Queue {
  /** How to start a waiting recording, and the program its edit runs, by its editor's noun. */
  editors: Map<Noun, { begin: (id: string) => Promise<void>; job: string }>;
  /** Only one look for the next edit at a time, so two never start together. */
  tail: Promise<void>;
  /** The next look while an edit this server did not start runs: one an earlier server started. */
  timer?: NodeJS.Timeout;
}
const queue: Queue = (shared.studioQueue ??= { editors: new Map(), tail: Promise.resolve() });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const InLine = z.object({
  state: z.enum(["waiting", "working"]),
  since: z.string().optional(),
  startedAt: z.string().optional(),
  pid: z.int().min(2).optional(),
});

/** Start the recording that has waited longest, once no edit runs. It never throws. */
function next(): Promise<void> {
  const look = async () => {
    clearTimeout(queue.timer);
    const { clipDir, shortsDir, podcastDir } = directories();
    const homes: [Noun, string][] = [
      ["clip", clipDir],
      ["shorts", shortsDir],
      ["podcast", podcastDir],
    ];
    let running = false;
    const waiting: { since: string; id: string; begin: (id: string) => Promise<void> }[] = [];
    for (const [noun, home] of homes)
      for (const id of await readdir(home).catch(() => [])) {
        if (!UUID.test(id)) continue;
        const folder = join(home, id);
        const status = await readJson(join(folder, "status.json"), InLine);
        const editor = queue.editors.get(noun);
        if (status?.state === "waiting" && status.since && editor)
          waiting.push({ since: status.since, id, begin: editor.begin });
        else if (status?.state === "working" && !status.pid)
          running ||= Date.now() - +new Date(status.startedAt ?? 0) < 30_000;
        else if (status?.state === "working" && status.pid) {
          const group = await groupOf(status.pid, folder);
          // The edit ended, and its screen says it failed. What it left running only holds memory.
          if (editor && group.length && !group.some((line) => line.includes(editor.job)))
            await stop(folder);
          else running ||= group.length > 0;
        }
      }
    const first = waiting.sort((a, b) => a.since.localeCompare(b.since))[0];
    if (running && first) queue.timer = setTimeout(() => void next(), 5000).unref();
    if (!running && first) await first.begin(first.id);
  };
  queue.tail = queue.tail
    .then(look)
    .catch((e: unknown) => console.error("Studio could not start the next edit.", e));
  return queue.tail;
}

/** Changes to one recording take turns, so two tabs or a double press can never cross. */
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
 * The commands still running in the group this recording's edit led. The folder must be in each one,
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
/** Paths and switches the editors' programs need inside the desktop app. None is a key. */
const DESKTOP = ["REMOTION_BROWSER_EXECUTABLE", "STUDIO_BRAIN_DIR", "STUDIO_PROVIDERS_FILE"];

/** End the edit on record and every program it started, including ones that outlived it. */
async function stop(folder: string) {
  const status = await readJson(join(folder, "status.json"), Running);
  if (!status) return;
  if (!(await groupOf(status.pid, folder)).length) return;
  process.kill(-status.pid, "SIGKILL");
  for (let i = 0; i < 100 && (await groupOf(status.pid, folder)).length; i++) await delay(50);
}

/** undefined when the file is not there, null when it is not JSON of this shape. */
async function readJson<T>(file: string, shape: z.ZodType<T>): Promise<T | null | undefined> {
  const text = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return undefined;
    throw e;
  });
  if (text === undefined) return undefined;
  try {
    const read = shape.safeParse(JSON.parse(text));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: object) {
  await writeFile(file + ".next", JSON.stringify(value), { mode: 0o600 });
  await rename(file + ".next", file);
}

/** A film made again or removed while it was asked for is not there, which is no fault of the server. */
export async function sizeOf(film: string) {
  const found = await stat(film).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") throw new EditError("The edit is not ready.", 404);
    throw e;
  });
  return found.size;
}

async function held(folder: string) {
  return (await stat(join(folder, "source")).catch(() => null))?.size ?? 0;
}

/** MP4, MOV, MKV and WebM by their first bytes, so a playlist naming other files never reaches FFmpeg. */
function isVideo(head: Buffer) {
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return true;
  // The first box starts with its length in four bytes. Four characters of text mean a playlist.
  const box = head.toString("latin1", 4, 8);
  const text = /^[\s -~]{4}/.test(head.toString("latin1", 0, 4));
  return !text && ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(box);
}

/** Everything one editor needs from the server: its recordings on disk, and the routes to them. */
export function editStore<Asked extends object, Done extends object>(editor: Editor<Asked, Done>) {
  const record = editor.noun + ".json";
  const job = () => join(code(), editor.job);
  /** What was asked for a recording, as its record has it, and null when that does not parse. */
  const About = z.unknown().transform((raw, context): Source & Asked => {
    const source = Source.safeParse(raw);
    try {
      if (source.success)
        return { ...source.data, ...editor.asked(raw as Record<string, unknown>) };
    } catch {
      // Choices this Studio does not know.
    }
    context.addIssue({ code: "custom", message: DAMAGED });
    return z.NEVER;
  });
  const Done = z.intersection(
    z.object({ state: z.literal("done"), problem: z.string().optional() }),
    editor.done,
  );
  const Status: z.ZodType<Status<Done>> = z.union([
    z.object({ state: z.literal("waiting"), since: z.string() }),
    z.object({
      state: z.literal("working"),
      step: z.int().min(0),
      startedAt: z.string(),
      pid: z.int().min(2).optional(),
    }),
    z.object({ state: z.literal("failed"), message: z.string() }),
    Done,
  ]);
  const Last = z.object({ about: About, status: Done }) satisfies z.ZodType<Last<Asked, Done>>;
  const statusOf = (folder: string) => readJson(join(folder, "status.json"), Status);
  queue.editors.set(editor.noun, {
    begin: (id) =>
      inTurn(id, async () => {
        if ((await statusOf(folderOf(id)))?.state === "waiting") await start(id);
      }),
    job: editor.job,
  });

  /** Why this server can never edit here, whatever is put on this computer. */
  function barred() {
    // Recordings sit in one folder on this computer, which a server with many customers must not do.
    if (loadConfig(process.env).surface === "hosted")
      return `The ${editor.noun} editor runs on your own computer, not on the hosted Studio.`;
    // Finding and stopping an edit relies on ps and process groups.
    if (process.platform === "win32")
      return `The ${editor.noun} editor does not run on Windows yet.`;
    // A server built without the desktop app's staging can carry the job without its editor.
    if (!existsSync(job()) || !existsSync(join(code(), editor.needs)))
      return `This build does not include the ${editor.noun} editor. Start Studio from its source folder.`;
    return null;
  }
  /** Why this server cannot edit here now, if it cannot. */
  const unavailable = () => barred() ?? editor.missing?.() ?? null;

  /** The proxy checks every request; a route that changes something checks again, then answers. */
  async function answer(
    request: Request,
    work: () => Promise<Response>,
    refusal = unavailable,
  ): Promise<Response> {
    const protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : "http:";
    const read = request.method === "GET" || request.method === "HEAD";
    const status = authorize(request.headers, protocol, !read);
    if (status !== 200) return Response.json({ message: "Not allowed" }, { status });
    try {
      const why = refusal();
      if (why) throw new EditError(why, 503);
      return await work();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOSPC")
        return Response.json({ message: "The disk is full. Free some space." }, { status: 507 });
      if (e instanceof EditError)
        return Response.json({ message: e.message }, { status: e.status });
      throw e;
    }
  }

  /** One recording's folder. The id is checked here, so no caller can reach another path. */
  function folderOf(id: string) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
      throw new EditError("No such " + editor.noun, 404);
    return join(editor.home(), id);
  }

  const isEdit = async (pid: number | undefined, folder: string) =>
    (await groupOf(pid, folder)).some((line) => line.includes(editor.job));

  /** One recording as it stands. When making it again failed, its last film is still the answer. */
  async function read(id: string): Promise<Edit<Asked, Done>> {
    const now = await standing(id);
    if (now.state !== "failed") return now;
    const last = await readJson(join(folderOf(id), LAST.note), Last);
    return last ? { id, ...last.about, ...last.status, problem: now.message } : now;
  }

  async function standing(id: string): Promise<Edit<Asked, Done>> {
    const folder = folderOf(id);
    const about = await readJson(join(folder, record), About);
    if (about === undefined) throw new EditError("No such " + editor.noun, 404);
    if (!about) {
      const message = DAMAGED;
      const base = {
        id,
        ...editor.asked({}),
        name: "Unknown recording",
        size: 0,
        modified: 0,
        createdAt: "",
      };
      return { ...base, state: "failed", message };
    }
    const base = { id, ...about };
    const status = await statusOf(folder);
    if (status === undefined) {
      const received = await held(folder);
      if (received < about.size) return { ...base, state: "uploading", received };
      return { ...base, state: "failed", message: "The copy is complete, but no edit started." };
    }
    if (status?.state === "working" && !(await isEdit(status.pid, folder))) {
      // It may have finished between the two looks.
      const now = await statusOf(folder);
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

  /** Every recording, newest first. */
  async function list(): Promise<Edit<Asked, Done>[]> {
    // Recordings that waited while this server was stopped go on when their screen is open.
    void next();
    const ids = await readdir(editor.home()).catch(() => []);
    const found = await Promise.all(ids.map((id) => read(id).catch(() => null)));
    return found.filter((p) => p !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function create(input: unknown) {
    const given = (input ?? {}) as Record<string, unknown>;
    const { name, size, modified, own } = given;
    if (own !== true) throw new EditError("Say that the recording is yours first.");
    if (typeof name !== "string" || !name.trim()) throw new EditError("The file needs a name.");
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1)
      throw new EditError("The file is empty.");
    if (size > LARGEST) throw new EditError("The file is over 60 GB.", 413);
    const asked = editor.asked(given);
    await mkdir(editor.home(), { recursive: true, mode: 0o700 });
    const disk = await statfs(editor.home());
    // The copy, the edit and some room to work in.
    if (disk.bavail * disk.bsize < size * 2 + 1024 ** 3)
      throw new EditError("There is not enough free disk space for this recording.", 507);
    const id = randomUUID();
    await mkdir(folderOf(id), { mode: 0o700 });
    await writeJson(join(folderOf(id), record), {
      // Cutting can leave half an emoji, which no download name can carry.
      name: name.trim().slice(0, 200).toWellFormed(),
      size,
      modified: typeof modified === "number" ? modified : 0,
      createdAt: new Date().toISOString(),
      ...asked,
    } satisfies Source & Asked);
    return id;
  }

  /** Add the piece that starts at `from`. The last one starts the edit. Returns the bytes held. */
  async function addPiece(id: string, from: number, piece: Buffer) {
    const { received, queued } = await inTurn(id, async () => {
      const edit = await read(id);
      const folder = folderOf(id);
      if (edit.state !== "uploading") throw new EditError("This recording is already here.", 409);
      if (from !== edit.received) return { received: edit.received, queued: false };
      if (!piece.length || piece.length > PIECE || from + piece.length > edit.size)
        throw new EditError("That piece does not fit this recording.");
      if (from === 0 && !isVideo(piece)) {
        await rm(folder, { recursive: true, force: true });
        throw new EditError("This is not an MP4, MOV, MKV or WebM video.", 415);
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
      const queued = received === edit.size;
      if (queued) await wait(id);
      return { received, queued };
    });
    if (queued) await next();
    return received;
  }

  /**
   * Edit it again: after a failure, or with other choices where the editor offers any. `before` runs
   * in the same turn, once the edit is known to be able to start.
   */
  function again(id: string, input: unknown, before?: () => Promise<void>) {
    return inTurn(id, async () => {
      const edit = await read(id);
      // A second tab's word corrections come here too. Say they were not kept.
      if (edit.state === "working" || edit.state === "waiting")
        throw new EditError(
          "Studio is still making this, so nothing you sent was saved. Send it again when it is done.",
          409,
        );
      if (edit.state !== "failed" && !(editor.remakes && edit.state === "done"))
        throw new EditError("Only an edit that failed can be started again.", 409);
      if (!edit.size || (await held(folderOf(id))) !== edit.size)
        throw new EditError("The recording is not complete. Remove it and add it again.", 409);
      await before?.();
      if (edit.state === "done" && !edit.problem) await setAside(folderOf(id));
      if (input) {
        const { name, size, modified, createdAt } = edit;
        const asked = editor.asked(input as Record<string, unknown>);
        const about = { name, size, modified, createdAt, ...asked };
        await writeJson(join(folderOf(id), record), about);
      }
      await wait(id);
    }).finally(next);
  }

  /** Get in line for the one edit that runs at a time. Call it only inside a turn. */
  async function wait(id: string) {
    // An edit that died can leave its programs running. The status names them only until here.
    await stop(folderOf(id));
    const since = new Date().toISOString();
    await writeJson(join(folderOf(id), "status.json"), {
      state: "waiting",
      since,
    } satisfies Status<Done>);
  }

  /** Keep the finished film until the next one is finished too. An editor of many films has none. */
  async function setAside(folder: string) {
    const about = await readJson(join(folder, record), About);
    const status = await statusOf(folder);
    const made = existsSync(join(folder, "edit.mp4"));
    // Without its own film, an earlier start may have stopped between the two steps below.
    if (!about || status?.state !== "done" || !(made || existsSync(join(folder, LAST.film))))
      return;
    // The note goes first and comes last, so it never names a film that is not its own.
    await rm(join(folder, LAST.note), { force: true });
    if (made) await rename(join(folder, "edit.mp4"), join(folder, LAST.film));
    await writeJson(join(folder, LAST.note), { about, status } satisfies Last<Asked, Done>);
  }

  /** Start the edit and wait until its process is on record. Call it only inside a turn. */
  async function start(id: string) {
    const folder = folderOf(id);
    const statusFile = join(folder, "status.json");
    await stop(folder);
    // An earlier run may have left its working files.
    for (const name of await readdir(folder))
      if (!["source", record, ...Object.values(LAST), ...(editor.keeps ?? [])].includes(name))
        await rm(join(folder, name), { recursive: true, force: true });
    const startedAt = new Date().toISOString();
    await writeJson(statusFile, { state: "working", step: 0, startedAt } satisfies Status<Done>);
    // Temporary sound and pictures stay in the recording's folder, so removing it removes them too.
    await mkdir(join(folder, "tmp"), { mode: 0o700 });
    // The edit needs no key or address, so it gets none of this server's environment.
    const env: Record<string, string | undefined> = { TMPDIR: join(folder, "tmp") };
    for (const key of ["PATH", "HOME", "LANG", ...DESKTOP]) env[key] = process.env[key];
    Object.assign(env, editor.env());
    // https://www.electronjs.org/docs/latest/api/environment-variables#electron_run_as_node
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
    // By its full path, because the desktop app has no node_modules in its data folder.
    const tsx = pathToFileURL(join(code(), "node_modules/tsx/dist/loader.mjs")).href;
    // Its own process group, so removing the recording also stops the FFmpeg it runs.
    const child = spawn(process.execPath, ["--import", tsx, job(), folder], {
      cwd: root(),
      detached: true,
      stdio: "ignore",
      env: env as NodeJS.ProcessEnv,
    });
    let over = false;
    child.once("error", () => (over = true));
    child.once("exit", () => {
      over = true;
      void next();
    });
    for (let i = 0; i < 600; i++) {
      const status = await statusOf(folder);
      if (status && (status.state !== "working" || status.pid)) return;
      if (over) break;
      await delay(50);
    }
    if (child.pid && !over) process.kill(-child.pid, "SIGKILL");
    await writeJson(statusFile, {
      state: "failed",
      message: "The edit could not start.",
    } satisfies Status<Done>);
  }

  /** Stop its edit if one is running, then delete Studio's copy and the edit. */
  function remove(id: string) {
    return inTurn(id, async () => {
      await read(id);
      const folder = folderOf(id);
      await stop(folder);
      await rm(folder, { recursive: true, force: true, maxRetries: 3 });
    }).finally(() => void next());
  }

  /** The finished edit on disk. */
  async function film(id: string) {
    const edit = await read(id);
    if (edit.state !== "done") throw new EditError("The edit is not ready.", 404);
    const made = join(folderOf(id), "edit.mp4");
    // Studio may have stopped just after setting the film aside, before anything replaced it.
    const file = edit.problem || !existsSync(made) ? join(folderOf(id), LAST.film) : made;
    return { file, size: await sizeOf(file), name: edit.name };
  }

  type Context = { params: Promise<{ id: string }> };
  const done = () => new Response(null, { status: 204 });
  /** Announce a recording: its name, its size and that it is yours. The pieces follow by PUT. */
  const all = {
    POST: (request: Request) =>
      answer(request, async () =>
        Response.json({ id: await create(await request.json().catch(() => null)) }),
      ),
  };
  const one = {
    /** Play or download the finished edit. Players seek in long films by asking for ranges. */
    GET: (request: Request, { params }: Context) =>
      answer(request, async () => {
        const { file, size, name } = await film((await params).id);
        return sendFilm(request, file, size, name.replace(/\.[^.]*$/, "") + "-edit.mp4");
      }),
    /** One piece of the recording, starting at the byte named by ?from=. */
    PUT: (request: Request, { params }: Context) =>
      answer(request, async () => {
        const from = Number(new URL(request.url).searchParams.get("from"));
        const piece = Buffer.from(await request.arrayBuffer());
        return Response.json({ received: await addPiece((await params).id, from, piece) });
      }),
    /** Edit it again. Other choices, if any, come as JSON. */
    POST: (request: Request, { params }: Context) =>
      answer(request, async () => {
        await again((await params).id, await request.json().catch(() => null));
        return done();
      }),
    DELETE: (request: Request, { params }: Context) =>
      answer(request, async () => {
        await remove((await params).id);
        return done();
      }),
  };
  return { barred, unavailable, answer, read, folderOf, again, list, remove, all, one };
}
