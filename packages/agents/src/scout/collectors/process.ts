import { spawn } from "node:child_process";
import { existsSync, lstatSync, realpathSync, rmSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { SourceItem } from "@studio/core";
import { pollDeadline } from "../quota";

export const root = resolve(import.meta.dirname, "../../../../..");
export const base = join(root, ".studio/collectors");
export const python = join(base, "venv/bin/python");
export const model = join(base, "ggml-small.bin");
export const versions = {
  instagram: "instaloader 4.16.1",
  x: "twscrape 0.21.1",
  linkedin: "linkedin_scraper 3.1.4",
  video: "yt-dlp 2026.12.12",
} as const;
export type Kind = keyof typeof versions;
export type Job = { kind: Kind | "scenes"; target: string; session?: string };
export const cleanPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";

/** Require a private single-link regular file outside the workspace. */
export function burner(path?: string) {
  if (!path || !isAbsolute(path)) return;
  try {
    const file = realpathSync(path);
    const info = lstatSync(path);
    if (
      file.toLowerCase().startsWith(root.toLowerCase() + "/") ||
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o077 ||
      info.size > 65536
    )
      return;
    return file;
  } catch {
    return;
  }
}

/** Check the exact distribution installed by the locked macOS environment. */
export function installed(kind: Kind) {
  const [name, version] = versions[kind].split(" ");
  return (
    existsSync(python) &&
    existsSync(
      join(
        base,
        "venv/lib/python3.15/site-packages",
        name!.replaceAll("-", "_") + "-" + version + ".dist-info/METADATA",
      ),
    ) &&
    (kind !== "linkedin" ||
      existsSync(
        join(
          base,
          "browsers/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell",
        ),
      ))
  );
}

export class WorkerFailure extends Error {}
const error = z.enum([
  "login or challenge",
  "HTTP 429",
  "HTTP 401",
  "HTTP 403",
  "HTTP 999",
  "request cap",
  "invalid burner file",
  "duration unavailable or over cap",
  "host denied",
  "DownloadError",
  "KeyError",
  "LoginRequiredException",
  "ConnectionException",
  "BadResponseException",
  "QueryReturnedBadRequestException",
  "ProfileNotExistsException",
  "FileNotFoundError",
  "format unavailable",
  "restricted video",
  "geo restricted",
  "not found",
  "no video in post",
  "network error",
  "over size cap",
  "media refused",
]);
// Python exception class names carry no remote text, so they are safe to report.
const exceptionName = z.string().regex(/^[A-Z][A-Za-z]{2,60}$/);
/** Reject mixed envelopes and never carry exception text from the remote site to logs. */
export function workerValue(input: unknown) {
  const result = z
    .union([z.strictObject({ error: z.string() }), z.strictObject({ value: z.unknown() })])
    .parse(input);
  if ("error" in result)
    throw new WorkerFailure(
      error.safeParse(result.error).data ?? exceptionName.safeParse(result.error).data ?? "worker failed",
    );
  return result.value;
}

const posts = z
  .array(
    z.object({
      linkedin_url: z.url().nullable(),
      text: z.string().nullable(),
      reactions_count: z.int().nonnegative().nullable(),
      comments_count: z.int().nonnegative().nullable(),
    }),
  )
  .max(5);

const OWNER_FILE = "owner.pid";
const STALE_GRACE_MS = 60_000;
const JOB_KINDS = [...Object.keys(versions), "scenes"] as const;
const SIGNALS = ["SIGINT", "SIGTERM"] as const;

export interface ActiveJob {
  pid?: number;
  cwd: string;
}

const activeJobs = new Set<ActiveJob>();
let signalsAttached = false;

function detachSignals() {
  if (!signalsAttached) return;
  for (const sig of SIGNALS) process.off(sig, onSignal);
  signalsAttached = false;
}

function onSignal(signal: NodeJS.Signals) {
  const jobs = [...activeJobs];
  activeJobs.clear();
  detachSignals();
  // Terminate every child group before removing directories so exiting workers stop touching files.
  for (const job of jobs) {
    if (job.pid) {
      try {
        process.kill(-job.pid, "SIGKILL");
      } catch {
        /* Already exited. */
      }
    }
  }
  for (const job of jobs) {
    try {
      rmSync(job.cwd, { recursive: true, force: true });
    } catch {
      /* Best effort during signal exit. */
    }
  }
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

/** Register an active job directory (and optional child group PID) for SIGINT/SIGTERM cleanup. */
export function trackJob(job: ActiveJob) {
  activeJobs.add(job);
  if (!signalsAttached) {
    for (const sig of SIGNALS) process.on(sig, onSignal);
    signalsAttached = true;
  }
  return () => {
    activeJobs.delete(job);
    if (activeJobs.size === 0) detachSignals();
  };
}

function isPidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function sweepPrefix(parent: string, prefix: string) {
  let entries: string[];
  try {
    entries = await readdir(parent);
  } catch {
    return;
  }
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.startsWith(prefix)) continue;
    const path = join(parent, entry);
    let info;
    try {
      info = await lstat(path);
    } catch {
      continue;
    }
    if (!info.isDirectory()) continue;
    let owner: string | undefined;
    try {
      const pidFile = join(path, OWNER_FILE);
      if ((await lstat(pidFile)).isFile()) owner = (await readFile(pidFile, "utf8")).trim();
    } catch {
      /* Missing or unreadable owner file; fall back to mtime grace window. */
    }
    if (owner && /^\d+$/.test(owner)) {
      const pid = Number.parseInt(owner, 10);
      if (Number.isSafeInteger(pid) && pid > 0 && isPidAlive(pid)) continue;
    } else if (now - info.mtimeMs <= STALE_GRACE_MS) {
      continue;
    }
    await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}

/** Remove job and watch directories left under dir by dead runs without touching live ones. */
export async function cleanupStale(dir = base) {
  await sweepPrefix(dir, "studio-watch-");
  for (const kind of JOB_KINDS) await sweepPrefix(join(dir, kind), "job-");
}

/** Create a private temp directory marked with this process's PID for stale-run detection. */
export async function createJobDir(parent: string, prefix: string) {
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(parent, prefix));
  try {
    await writeFile(join(dir, OWNER_FILE), String(process.pid), { mode: 0o600 });
    return dir;
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}

export interface WorkerRuntime {
  baseDir?: string;
  command?: string;
  args?: string[];
}

/** Run in a private directory with no inherited settings. Never surface stderr or unparsed output. */
export async function worker(job: Job, destination?: string, runtime?: WorkerRuntime) {
  const baseDir = runtime?.baseDir ?? base;
  await cleanupStale(baseDir);
  const cwd = await createJobDir(join(baseDir, job.kind), "job-");
  const active: ActiveJob = { cwd };
  const untrack = trackJob(active);
  try {
    const li = job.kind === "linkedin";
    const env = { HOME: cwd, TMPDIR: cwd, PATH: "/usr/bin:/bin" } as unknown as NodeJS.ProcessEnv;
    if (job.kind === "x") Object.assign(env, { TWS_TELEMETRY: "0", TWS_HTTP_BACKEND: "httpx" });
    if (li)
      Object.assign(env, {
        PLAYWRIGHT_BROWSERS_PATH: join(baseDir, "browsers"),
        PYTHONPATH: join(root, "collectors/browser"),
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHON_DOTENV_DISABLED: "1",
      });
    const args =
      runtime?.args ??
      (li
        ? [
            "-sP",
            "-m",
            "linkedin_scraper",
            "posts",
            "https://www.linkedin.com/company/" + job.target + "/",
            "--session",
            job.session!,
            "--limit",
            "3",
            "--no-stealth",
          ]
        : ["-I", join(root, "collectors/worker.py")]);
    const command = runtime?.command ?? python;
    const signal = pollDeadline.getStore();
    signal?.throwIfAborted();
    const raw = await new Promise<string>((accept, reject) => {
      const child = spawn(command, args, {
        cwd,
        env,
        detached: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      active.pid = child.pid;
      let output = "";
      const kill = () => {
        if (child.pid)
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            /* Already exited. */
          }
      };
      const timer = setTimeout(kill, 120000);
      signal?.addEventListener("abort", kill, { once: true });
      child.stdin.on("error", () => {});
      child.stdin.end(li ? "" : JSON.stringify(job));
      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString("latin1");
        if (output.length > 512000) kill();
      });
      child.on("error", () => {
        active.pid = undefined;
        reject(new WorkerFailure("worker unavailable"));
      });
      child.on("close", (code) => {
        active.pid = undefined;
        clearTimeout(timer);
        signal?.removeEventListener("abort", kill);
        if (li) kill();
        if (code !== 0)
          reject(
            new WorkerFailure(
              li && (code === 3 || code === 4)
                ? "login or challenge"
                : code === null
                  ? "timeout or resource limit"
                  : "worker exited " + code,
            ),
          );
        else accept(Buffer.from(output, "latin1").toString());
      });
    });
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new WorkerFailure("worker printed no result");
    }
    if (li)
      return posts.parse(json).flatMap((p) => {
        if (
          !p.linkedin_url ||
          !p.text ||
          new URL(p.linkedin_url).origin !== "https://www.linkedin.com"
        )
          return [];
        return [
          SourceItem.parse({
            source: "rss",
            sourceItemId: "linkedin:" + p.linkedin_url,
            url: p.linkedin_url,
            title: p.text.slice(0, 512),
            authorId: job.target,
            stats: {
              likes: p.reactions_count ?? undefined,
              comments: p.comments_count ?? undefined,
            },
          }),
        ];
      });
    const value = workerValue(json);
    if (job.kind === "scenes") return z.array(z.number().nonnegative()).max(5000).parse(value);
    if (job.kind === "video") {
      const size = z
        .int()
        .positive()
        .max(128 * 1024 * 1024)
        .parse(value);
      const clip = join(cwd, "clip.mp4");
      if (!destination || !lstatSync(clip).isFile() || (await stat(clip)).size !== size)
        throw new WorkerFailure("invalid media");
      await copyFile(clip, destination);
      return size;
    }
    return SourceItem.array().max(5).parse(value);
  } finally {
    await rm(cwd, { recursive: true, force: true });
    untrack();
  }
}
