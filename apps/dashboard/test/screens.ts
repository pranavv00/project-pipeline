// Screenshots of a running dashboard through headless Chrome's DevTools protocol.
// https://chromedevtools.github.io/devtools-protocol/
//
//   From the root, run pnpm studio demo-world before starting the dashboard.
//   node --import tsx test/screens.ts --sign-in <the link the server printed> --only today,styles
//   node --import tsx test/screens.ts --sign-in <link> --path /autopilot --name autopilot
//
// Shots land in docs/screens/ as PNG. Set CHROME_PATH to use another browser binary.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { browserCookie, operator } from "./sign-in";

export interface Shot {
  name: string;
  path: string;
  width: number;
  height: number;
  /** Capture the whole scrollable page instead of the viewport. */
  full?: boolean;
  /** Emulate prefers-reduced-motion: reduce. */
  reduced?: boolean;
  /** Page scripts run in order after load; each may return a promise. */
  steps?: string[];
  /** Page scripts run after the capture, to undo what the steps did. */
  after?: string[];
}

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
// Helpers the steps below use, installed once per page.
const helpers = `
window.__q = (s) => document.querySelector(s);
window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
window.__click = async (s) => { const el = document.querySelector(s); if (!el) throw new Error("missing " + s); el.click(); await window.__wait(350); };
window.__type = async (s, text) => { const el = document.querySelector(s); el.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, text); el.dispatchEvent(new Event("input", { bubbles: true })); await window.__wait(200); };
window.__key = async (key, opts = {}) => { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...opts })); await window.__wait(300); };
`;

const SCREENS = [
  "autopilot",
  "clip",
  "shorts",
  "podcast",
  "brain",
  "styles",
  "controller",
  "accounts",
];
// Every decision waits five seconds for Undo before it is sent, and a closing page sends it. The
// shots that decide something press Undo after the capture, so taking screenshots never changes
// the world they show.
const UNDO = `const b = document.querySelector('.toast .undo'); if (b) { b.click(); await __wait(300); }`;

export const SHOTS: Shot[] = [
  { name: "today", path: "/today", ...desktop },
  { name: "today-phone", path: "/today", ...phone },
  { name: "today-1920", path: "/today", width: 1920, height: 1080 },
  {
    name: "today-day-open",
    path: "/today",
    ...desktop,
    steps: [
      `await __click('.day-line')`,
      `document.querySelector('.day').scrollIntoView()`,
      `await __wait(300)`,
    ],
  },
  {
    name: "today-detail",
    path: "/today",
    ...desktop,
    steps: [`await __click('.decision.hero .decision-more')`, `await __wait(500)`],
  },
  {
    name: "today-rejecting",
    path: "/today",
    ...desktop,
    steps: [
      `await __click('.decision.row [data-action="reject"]')`,
      `await __type('.decision.row .reject input[name="reason"]', "The benchmark source is a vendor blog")`,
    ],
  },
  {
    name: "today-change",
    path: "/today",
    ...desktop,
    steps: [`await __click('.decision.hero [data-action="change"]')`],
  },
  {
    name: "today-change-phone",
    path: "/today",
    ...phone,
    steps: [`await __click('.decision.hero [data-action="change"]')`],
  },
  {
    name: "today-decided",
    path: "/today",
    ...desktop,
    steps: [`await __click('.decision [data-action="approve"]')`, `await __wait(700)`],
    after: [UNDO],
  },
  {
    name: "today-decided-phone",
    path: "/today",
    ...phone,
    steps: [`await __click('.decision [data-action="approve"]')`, `await __wait(700)`],
    after: [UNDO],
  },
  {
    name: "palette",
    path: "/today",
    ...desktop,
    steps: [`await __key("k", { metaKey: true })`, `await __wait(900)`],
  },
  { name: "shortcuts", path: "/today", ...desktop, steps: [`await __key("?")`] },
  ...[desktop, phone].map((size) => ({
    name: size === desktop ? "results" : "results-phone",
    path: "/results",
    ...size,
  })),
  ...SCREENS.flatMap((s) => [
    { name: s, path: "/" + s, ...desktop },
    { name: s + "-phone", path: "/" + s, ...phone },
  ]),
  {
    name: "style-open",
    path: "/styles",
    ...desktop,
    steps: [`await __click('.style-tile')`, `await __wait(2500)`],
  },
  {
    name: "brain-note",
    path: "/brain?note=demo%2Fniche",
    ...desktop,
    steps: [`document.querySelector("#note").scrollIntoView()`, `await __wait(300)`],
  },
  { name: "design", path: "/design", ...desktop, full: true },
];

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  const found = candidates.find((c) => c && existsSync(c));
  if (!found) throw new Error("No Chrome found. Set CHROME_PATH.");
  return found;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** A minimal DevTools protocol client over the browser's WebSocket. */
export class Cdp {
  private id = 0;
  private pending = new Map<number, Pending>();
  constructor(private ws: WebSocket) {
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
      };
      if (msg.id === undefined) return;
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(msg.error.message));
      else p?.resolve(msg.result);
    });
  }
  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise<T>((resolve, reject) =>
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject }),
    );
  }
}

export async function launch() {
  const profile = await mkdtemp(join(tmpdir(), "studio-screens-"));
  const child = spawn(
    chromePath(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      "--font-render-hinting=none",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let port = "";
  let path = "";
  for (let i = 0; i < 100 && !port; i++) {
    await delay(100);
    const text = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    [port = "", path = ""] = text.split("\n");
  }
  if (!port) throw new Error("Chrome did not open a debugging port");
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return {
    cdp: new Cdp(ws),
    async close() {
      ws.close();
      child.kill();
      await delay(200);
      await rm(profile, { recursive: true, force: true });
    },
  };
}

/** Take one screenshot and return the PNG bytes. */
async function capture(cdp: Cdp, base: string, shot: Shot, cookie = "") {
  const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const s = (method: string, params: Record<string, unknown> = {}) =>
    cdp.send<Record<string, unknown>>(method, params, sessionId);
  try {
    await s("Page.enable");
    await s("Runtime.enable");
    await s("Emulation.setDeviceMetricsOverride", {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 1,
      mobile: shot.width < 600,
    });
    await s("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: "dark" },
        { name: "prefers-reduced-motion", value: shot.reduced ? "reduce" : "no-preference" },
      ],
    });
    // A dead server or an error page must fail the run, not become a screenshot.
    const page = await fetch(base + shot.path, { headers: { cookie } });
    if (!page.ok) throw new Error(shot.name + ": HTTP " + page.status);
    await s("Page.navigate", { url: base + shot.path });
    // Wait for the document, fonts and a settled frame.
    for (let i = 0; i < 100; i++) {
      const r = (await s("Runtime.evaluate", {
        expression: "document.readyState",
        returnByValue: true,
      })) as { result: { value: string } };
      if (r.result.value === "complete") break;
      await delay(100);
    }
    await s("Runtime.evaluate", {
      expression: "document.fonts.ready.then(() => new Promise(r => setTimeout(r, 600)))",
      awaitPromise: true,
    });
    await s("Runtime.evaluate", { expression: helpers });
    if (shot.path === "/styles") {
      const ready = (await s("Runtime.evaluate", {
        expression: `(async () => {
          for (let i = 0; i < 60; i++) {
            const posters = document.querySelectorAll(".style-tile");
            if (posters.length && [...posters].every(el => el.querySelector(".sample-still > *"))) return true;
            await __wait(100);
          }
          return false;
        })()`,
        awaitPromise: true,
        returnByValue: true,
      })) as { result: { value: boolean } };
      if (!ready.result.value) throw new Error("Style samples did not load");
    }
    for (const step of shot.steps ?? []) {
      const r = (await s("Runtime.evaluate", {
        expression: `(async () => { ${step}; })()`,
        awaitPromise: true,
      })) as { exceptionDetails?: { exception?: { description?: string } } };
      if (r.exceptionDetails)
        throw new Error(shot.name + ": " + r.exceptionDetails.exception?.description);
    }
    await delay(300);
    let clip;
    if (shot.full) {
      const metrics = (await s("Page.getLayoutMetrics")) as {
        cssContentSize: { width: number; height: number };
      };
      clip = {
        x: 0,
        y: 0,
        width: shot.width,
        height: Math.ceil(metrics.cssContentSize.height),
        scale: 1,
      };
    }
    const { data } = (await s("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: !!shot.full,
      ...(clip ? { clip } : {}),
    })) as { data: string };
    for (const step of shot.after ?? [])
      await s("Runtime.evaluate", {
        expression: `(async () => { ${step}; })()`,
        awaitPromise: true,
      });
    return Buffer.from(data, "base64");
  } finally {
    await cdp.send("Target.closeTarget", { targetId });
  }
}

function arg(name: string) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const { base, cookie } = await operator();
  const out = resolve(arg("out") ?? "docs/screens");
  const only = arg("only")?.split(",");
  const full = process.argv.includes("--full");
  const custom = arg("path");
  const shots: Shot[] = custom
    ? [
        {
          name: arg("name") ?? "shot",
          path: custom,
          width: Number(arg("width") ?? 1440),
          height: Number(arg("height") ?? 900),
          full,
          reduced: process.argv.includes("--reduced"),
        },
      ]
    : SHOTS.filter((s) => !only || only.includes(s.name)).map((s) => (full ? { ...s, full } : s));
  await mkdir(out, { recursive: true });
  const browser = await launch();
  try {
    if (cookie)
      await browser.cdp.send("Storage.setCookies", { cookies: [browserCookie(base, cookie)] });
    for (const shot of shots) {
      const png = await capture(browser.cdp, base, shot, cookie);
      await writeFile(join(out, shot.name + ".png"), png);
      console.log("saved", join(out, shot.name + ".png"));
    }
  } finally {
    await browser.close();
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) await main();
