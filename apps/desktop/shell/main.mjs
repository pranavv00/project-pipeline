import process from "node:process";
import console from "node:console";
import { setTimeout, clearTimeout } from "node:timers";

import { app, BrowserWindow, dialog, safeStorage, session, utilityProcess } from "electron";
import updater from "electron-updater";
import { shellEnv } from "shell-env";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { URL, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
  localDoctor,
  localDescriptors,
  claim,
  loginEnv,
  coreEnv,
  freePort,
  startTemporal,
  unlock,
} from "./lifecycle.mjs";

const bin = join(process.resourcesPath, "bin");
const runtime = join(process.resourcesPath, "runtime");
app.setName("Studio");
const dir = app.getPath("userData");
let window, temporal, core, boot, origin;
let quitting = false;
let failures = 0;
const token = randomBytes(32).toString("base64url");

function focus() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function providers() {
  // https://github.com/sindresorhus/shell-env
  const shell = await shellEnv();
  const provider = join(runtime, "packages/agents/src/providers");

  const integrated = existsSync(join(provider, "catalog.ts"));
  const first = join(dir, integrated ? "doctor.done" : "local-doctor.done");
  if (integrated) await import(pathToFileURL(join(runtime, "register.mjs")));
  const { descriptors, presets } = integrated
    ? await import(pathToFileURL(join(provider, "catalog.ts")))
    : { descriptors: localDescriptors, presets: { openai: { key: "OPENAI_API_KEY" } } };
  const env = loginEnv(shell, descriptors);
  if (!existsSync(first)) {
    const { diagnose } = integrated
      ? await import(pathToFileURL(join(provider, "process.ts")))
      : { diagnose: localDoctor };
    const keys = new Set([
      "ANTHROPIC_API_KEY",
      ...Object.values(presets)
        .map((p) => p.key)
        .filter(Boolean),
    ]);
    if (integrated) {
      const { readSettings } = await import(pathToFileURL(join(provider, "settings.ts")));
      for (const instance of readSettings(join(dir, "providers.json")).instances)
        if (instance.keyEnv) keys.add(instance.keyEnv);
    }
    const statuses = [...keys].map(
      (k) => k + " — " + (shell[k]?.trim() ? "set in shell" : "unset"),
    );
    await dialog.showMessageBox({
      message: "Studio providers",
      detail: [...(await diagnose(env)), "", ...statuses].join("\n"),
      buttons: ["Continue"],
    });
    await writeFile(first, "1");
  }
  return env;
}

async function show(url) {
  const ses = session.fromPartition("studio");
  origin = url;
  // Cookies are scoped to hosts, not ports. Keep this session on the current server.
  ses.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, ({ url }, done) => {
    done({ cancel: new URL(url).origin !== origin });
  });
  await ses.cookies.set({
    url,
    name: "studio-operator",
    value: token,
    httpOnly: true,
    sameSite: "strict",
    path: "/",
  });
  if (!window) {
    window = new BrowserWindow({
      width: 1320,
      height: 860,
      show: false,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: join(import.meta.dirname, "preload.cjs"),
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, url) => {
      if (new URL(url).origin !== origin) event.preventDefault();
    });
    window.once("closed", () => app.quit());
  }
  await window.loadURL(url + "/today");
  focus();
}

// https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/backend/DesktopBackendManager.ts
// https://www.electronjs.org/docs/latest/api/utility-process
async function launch(login, keys) {
  const port = await freePort();
  if (quitting) return;
  const url = "http://127.0.0.1:" + port;
  const env = coreEnv(login, dir, bin, port, temporal.address);
  const child = utilityProcess.fork(join(import.meta.dirname, "core.cjs"), [], { cwd: dir, env });
  const started = Date.now();
  let ready = false;
  child.once("spawn", () =>
    child.postMessage({ type: "boot", runtime, keys, STUDIO_SHELL_TOKEN: token }),
  );
  child.on("message", (value) => {
    if (value === "ready") ready = true;
  });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  core = { child, exited };
  void exited
    .then(async () => {
      core = undefined;
      origin = undefined;
      if (quitting) return;
      window?.hide();
      if (ready && Date.now() - started > 120000) failures = 0;
      if (++failures > 6)
        return fail(
          "Studio could not restart. Check the data folder and close any CLI holding its database.",
        );
      await delay(Math.min(30000, 500 * 2 ** (failures - 1)));
      if (!quitting) await launch(login, keys);
    })
    .catch(() => fail("Core restart failed."));
  while (!quitting && core?.child === child && Date.now() - started < 120000) {
    if (ready) {
      const result = await globalThis
        .fetch(url + "/today", {
          headers: { cookie: "studio-operator=" + token },
          redirect: "manual",
          signal: globalThis.AbortSignal.timeout(5000),
        })
        .catch(() => null);
      await result?.body?.cancel();
      if (result?.ok && !quitting && core?.child === child) {
        await show(url);
        return;
      }
    }
    await delay(200);
  }
  if (!quitting && core?.child === child) child.kill();
}

function fail(message) {
  if (quitting) return;
  dialog.showErrorBox("Studio", message);
  app.quit();
}

async function start() {
  await app.whenReady();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // The per-user NSIS install is writable. Rebuild links before loading any TS.
  const manifest = join(process.resourcesPath, "junctions.json");
  if (process.platform === "win32" && existsSync(manifest)) {
    for (const [link, target] of JSON.parse(await readFile(manifest, "utf8"))) {
      const path = join(runtime, link);
      if (!existsSync(path)) await symlink(join(runtime, target), path, "junction");
    }
  }
  process.env.STUDIO_PROVIDERS_FILE = join(dir, "providers.json");
  const login = await providers();
  const keys = await unlock(dir, safeStorage).catch((error) => {
    fail(error.message);
  });
  if (!keys || quitting) return;
  temporal = await startTemporal(
    join(bin, process.platform === "win32" ? "temporal.exe" : "temporal"),
    dir,
    () => fail("Temporal stopped unexpectedly."),
  );
  if (quitting) return;
  void launch(login, keys).catch(() => fail("Could not open Studio."));
  // https://www.electronjs.org/docs/latest/tutorial/updates
  // https://www.electron.build/docs/features/auto-update
  if (app.isPackaged && existsSync(join(process.resourcesPath, "app-update.yml"))) {
    updater.autoUpdater.on("error", () => console.warn("Update check unavailable"));
    void updater.autoUpdater.checkForUpdatesAndNotify().catch(() => undefined);
  }
}

async function stop() {
  await boot;
  if (core) {
    const { child, exited } = core;
    child.postMessage({ type: "stop" });
    const timer = setTimeout(() => child.kill(), 60000);
    await exited;
    clearTimeout(timer);
  }
  await temporal?.stop();
}

if (claim(app, focus)) {
  app.on("before-quit", (event) => {
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void stop().then(
      () => app.exit(0),
      () => app.exit(1),
    );
  });
  boot = start().catch(() =>
    fail("Could not start Studio. Check the user data folder and bundled services."),
  );
}
