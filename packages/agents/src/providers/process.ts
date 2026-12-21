import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { descriptors, type Enabled, type Launch } from "./catalog";

export class ProviderFailure extends Error {
  constructor(
    readonly code: "unavailable" | "not_signed_in" | "refused" | "timed_out",
    message: string,
  ) {
    super(message);
    this.name = "ProviderFailure";
  }
}
export interface Limits {
  env: Record<string, string | undefined>;
  timeoutMs: number;
  maxBytes: number;
}

async function isolated<T>(work: (cwd: string) => Promise<T>) {
  const cwd = await mkdtemp(join(tmpdir(), "studio-agent-"));
  try {
    return await work(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

// Never inherit process.env or run a shell. Bound both pipes together and kill the
// whole process group, including helpers that keep stdout open after the parent exits.
function execute(
  d: Pick<Enabled, "executable" | "env">,
  args: string[],
  stdin: string,
  cwd: string,
  limits: Limits,
) {
  const env: Record<string, string | undefined> = {};
  for (const name of ["PATH", ...d.env]) if (limits.env[name]) env[name] = limits.env[name];
  return new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      // Next augments ProcessEnv with a required NODE_ENV for its own process.
      // The child receives only the descriptor allowlist, even in a Next build.
      child = spawn(d.executable, args, {
        cwd,
        env: env as unknown as NodeJS.ProcessEnv,
        detached: true,
        stdio: "pipe",
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      reject(
        new ProviderFailure(
          "unavailable",
          code === "ENOENT" ? "CLI is not installed." : "Cannot start CLI.",
        ),
      );
      return;
    }
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let bytes = 0;
    function stop(error: ProviderFailure) {
      clearTimeout(timer);
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      reject(error);
    }
    const timer = setTimeout(
      () => stop(new ProviderFailure("timed_out", "Provider timed out.")),
      limits.timeoutMs,
    );
    child.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(
        new ProviderFailure(
          "unavailable",
          err.code === "ENOENT" ? "CLI is not installed." : "Cannot start CLI.",
        ),
      );
    });
    child.stdin!.on("error", () => {}); // Early exit closes the pipe before the prompt is drained.
    child.stdin!.end(stdin);
    for (const [stream, chunks] of [
      [child.stdout!, out],
      [child.stderr!, err],
    ] as const) {
      stream.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limits.maxBytes)
          stop(new ProviderFailure("refused", "CLI output size limit exceeded."));
        else chunks.push(chunk);
      });
    }
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString(),
        stderr: Buffer.concat(err).toString(),
      });
    });
  });
}

/** Run a descriptor in a private workspace. Only trusted metadata goes in files. */
export async function invoke(d: Enabled, input: Omit<Launch, "schemaFile">, limits: Limits) {
  return isolated(async (cwd) => {
    const launch = { ...input, schemaFile: join(cwd, "answer.schema.json") };
    await writeFile(launch.schemaFile, input.schema);
    if (d.config) await writeFile(join(cwd, "opencode.json"), JSON.stringify(d.config));
    const { code, stdout, stderr } = await execute(d, d.args(launch), d.stdin(launch), cwd, limits);
    if (code !== 0) {
      if (d.loginError.test(stderr + stdout))
        throw new ProviderFailure("not_signed_in", "CLI is not signed in.");
      throw new ProviderFailure("unavailable", "CLI failed. Check model, permissions and sign-in.");
    }
    return stdout;
  });
}

/** Probe only help/version and account status. Never expose their output. */
export async function diagnose(env: Record<string, string | undefined>) {
  const limits = { env, maxBytes: 256 * 1024, timeoutMs: 20000 };
  return Promise.all(
    Object.entries(descriptors).map(async ([name, d]) =>
      isolated(async (cwd) => {
        const label = name + (d.enabled ? "" : " (disabled, unverified)");
        try {
          const check = await execute(d, d.install, "", cwd, limits);
          if (d.identity && !d.identity.test(check.stdout + check.stderr))
            return label + " — executable belongs to another CLI";
          if (check.code !== 0 || !d.auth || !d.signedIn)
            return label + " — installed, sign-in unknown";
          const status = await execute(d, d.auth, "", cwd, limits);
          const output = status.stdout + "\n" + status.stderr;
          if (status.code === 0 && d.signedIn(output)) return label + " — installed, signed in";
          if (/operation not permitted|permission denied/i.test(output) && status.code !== 0)
            return label + " — installed, sign-in unknown";
          return (
            label +
            " — installed, " +
            (status.code === 0 || /not (logged|signed)|"loggedIn"\s*:\s*false/i.test(output)
              ? "not signed in"
              : "sign-in unknown")
          );
        } catch (e) {
          return (
            label +
            " — " +
            (e instanceof ProviderFailure &&
            e.code === "unavailable" &&
            e.message === "CLI is not installed."
              ? "not installed"
              : "probe failed")
          );
        }
      }),
    ),
  );
}
