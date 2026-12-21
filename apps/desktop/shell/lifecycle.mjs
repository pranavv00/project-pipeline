import process from "node:process";
import { setTimeout, clearTimeout } from "node:timers";
import { Buffer } from "node:buffer";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { join, delimiter } from "node:path";
import { createServer, connect } from "node:net";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

// https://www.electronjs.org/docs/latest/api/app#apprequestsingleinstancelockadditionaldata
/** Only the lock owner may start sidecars. */
export function claim(app, focus) {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }
  app.on("second-instance", focus);
  return true;
}

// https://www.electronjs.org/docs/latest/api/safe-storage
/** Keep the pair together. A damaged or inaccessible file must never trigger rotation. */
export async function unlock(dir, storage, platform = process.platform) {
  if (
    !storage.isEncryptionAvailable() ||
    (platform === "linux" && storage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Error(
      "Studio requires a working system keychain. Unlock it or enable Secret Service or KWallet. No secrets were saved.",
    );
  const file = join(dir, "keys.enc");
  let encrypted;
  try {
    encrypted = await readFile(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    encrypted = storage.encryptString(randomBytes(64).toString("base64"));
    const temporary = file + "." + randomBytes(12).toString("hex");
    await writeFile(temporary, encrypted, { flag: "wx", mode: 0o600 });
    await rename(temporary, file);
  }
  const bytes = Buffer.from(storage.decryptString(encrypted), "base64");
  if (bytes.length !== 64) throw new Error("Invalid Studio key file");
  return { account_token: bytes.subarray(0, 32), agent_key: bytes.subarray(32) };
}

/** Retain sign-in locations, never credentials, even if a descriptor requests one.
 * @returns {Record<string,string>}
 */
export function loginEnv(shell, descriptors) {
  const names = new Set(["PATH", ...Object.values(descriptors).flatMap((d) => d.env)]);
  return Object.fromEntries(
    [...names]
      .filter(
        (name) =>
          /^[A-Z_][A-Z0-9_]*$/.test(name) &&
          !/TOKEN|SECRET|KEY|KEK|VAULT|PASSWORD|DATABASE|NODE_OPTIONS|^LD_|^DYLD_/.test(name) &&
          shell[name],
      )
      .map((name) => [name, shell[name]]),
  );
}

/** Construct from a clean slate so fork cannot inherit the launcher environment.
 * @returns {Record<string,string>}
 */
export function coreEnv(login, dir, bin, port, address) {
  const ext = process.platform === "win32" ? ".exe" : "";
  return {
    ...login,
    PATH: [bin, login.PATH].filter(Boolean).join(delimiter),
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    TEMPORAL_ADDRESS: address,
    STUDIO_BRAIN_DIR: join(dir, "brain"),
    STUDIO_EMBEDDED_DIR: join(dir, "pglite"),
    STUDIO_OBJECT_DIR: join(dir, "objects"),
    STUDIO_PROVIDERS_FILE: join(dir, "providers.json"),
    REMOTION_BROWSER_EXECUTABLE: join(bin, "chrome", "chrome-headless-shell" + ext),
    PUBLISH_MODE: "dry_run",
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

/** Ask the OS for an ephemeral loopback port. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// https://docs.temporal.io/cli/server
/** Use a persistent SQLite store, even when the port changes on restart. */
export async function startTemporal(file, dir, onCrash) {
  const port = await freePort();
  const child = spawn(
    file,
    [
      "server",
      "start-dev",
      "--ip",
      "127.0.0.1",
      "--db-filename",
      join(dir, "temporal.db"),
      "--port",
      String(port),
      "--headless",
    ],
    { env: { HOME: dir }, cwd: dir, windowsHide: true, stdio: "ignore" },
  );
  let stopped = false;
  let failed = false;
  const done = new Promise((resolve) => {
    child.once("error", () => {
      failed = true;
    });
    child.once("close", () => {
      failed = true;
      resolve();
      if (!stopped) onCrash?.();
    });
  });
  async function stop() {
    stopped = true;
    if (!failed) child.kill();
    const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
    await done;
    clearTimeout(timer);
  }
  for (let i = 0; i < 600 && !failed; i++) {
    const up = await new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (up && !failed) return { address: "127.0.0.1:" + port, stop };
    await delay(100);
  }
  await stop();
  throw new Error("Temporal failed to start");
}

// Support installations built before pv1's full catalog is linked.
// https://code.claude.com/docs/en/cli-reference and https://developers.openai.com/codex/cli/reference/
export const localDescriptors = {
  claude: { env: ["HOME", "USER", "CLAUDE_CONFIG_DIR"], status: ["auth", "status"] },
  codex: { env: ["HOME", "CODEX_HOME"], status: ["login", "status"] },
};

/** Probe exit codes only. Never capture or display CLI output containing account details. */
export function localDoctor(env) {
  return Promise.all(
    Object.entries(localDescriptors).map(
      ([name, d]) =>
        new Promise((resolve) => {
          const child = spawn(name, d.status, {
            env: loginEnv(env, { d }),
            stdio: "ignore",
            windowsHide: true,
            timeout: 20000,
            killSignal: "SIGKILL",
          });
          child.once("error", (error) =>
            resolve(name + " — " + (error.code === "ENOENT" ? "not installed" : "probe failed")),
          );
          child.once("close", (code) =>
            resolve(
              name +
                " — installed, " +
                (code === 0 ? "signed in" : code === 1 ? "not signed in" : "sign-in unknown"),
            ),
          );
        }),
    ),
  );
}
