// Measures the production build in headless Chrome: time to first byte, time to interactive and
// screen-to-screen navigation for each screen. https://www.w3.org/TR/navigation-timing-2/
//
//   node --import tsx test/perf.ts --sign-in <the link the server printed> [--runs 5]
//
// TTI here is the end of the last long task (over 50 ms) after first contentful paint, or
// DOMContentLoaded when there is none: the moment the main thread is free to answer input.
// Navigation is timed from the click on a rail link until the new screen's heading is painted.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launch, type Cdp } from "./screens";
import { browserCookie, operator } from "./sign-in";

const SCREENS = [
  "today",
  "autopilot",
  "clip",
  "shorts",
  "podcast",
  "brain",
  "styles",
  "controller",
  "accounts",
];
const TITLES: Record<string, RegExp> = {
  today: /need you|Nothing needs you/,
  autopilot: /Autopilot/,
  brain: /Brain/,
  styles: /Styles/,
  controller: /Controller/,
  accounts: /Accounts/,
};

const OBSERVE = `
window.__long = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.startTime + e.duration); })
  .observe({ type: "longtask", buffered: true });
`;

async function page(cdp: Cdp) {
  const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const s = <T = Record<string, unknown>>(m: string, p: Record<string, unknown> = {}) =>
    cdp.send<T>(m, p, sessionId);
  await s("Page.enable");
  await s("Runtime.enable");
  await s("Network.enable");
  await s("Network.setCacheDisabled", { cacheDisabled: false });
  await s("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await s("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVE });
  const evaluate = async <T>(expression: string) =>
    (
      await s<{ result: { value: T } }>("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    ).result.value;
  return { s, evaluate, close: () => cdp.send("Target.closeTarget", { targetId }) };
}

async function until(evaluate: <T>(e: string) => Promise<T>, expression: string, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate<boolean>(expression)) return true;
    await delay(5);
  }
  return false;
}

const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)] ?? NaN;
};

async function main() {
  const arg = (n: string) => {
    const i = process.argv.indexOf("--" + n);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const { base, cookie } = await operator();
  const runs = Number(arg("runs") ?? 5);
  const browser = await launch();
  if (cookie)
    await browser.cdp.send("Storage.setCookies", { cookies: [browserCookie(base, cookie)] });
  const rows: {
    screen: string;
    ttfb: number;
    tti: number;
    feedback: number;
    nav: number;
    js: number;
    html: number;
  }[] = [];
  try {
    const p = await page(browser.cdp);
    // Warm the server once so the first screen is not charged for compiling or connecting.
    for (const screen of SCREENS) {
      await p.s("Page.navigate", { url: base + "/" + screen });
      await until(p.evaluate, "document.readyState === 'complete'");
    }
    for (const screen of SCREENS) {
      const ttfb: number[] = [];
      const tti: number[] = [];
      const nav: number[] = [];
      const feedback: number[] = [];
      let js = 0;
      let html = 0;
      for (let r = 0; r < runs; r++) {
        await p.s("Page.navigate", { url: base + "/" + screen });
        await until(p.evaluate, "document.readyState === 'complete'");
        await delay(1200);
        const t = await p.evaluate<{
          ttfb: number;
          dcl: number;
          fcp: number;
          last: number;
          js: number;
          html: number;
        }>(`(() => {
          const n = performance.getEntriesByType("navigation")[0];
          const js = performance.getEntriesByType("resource").filter((e) => e.name.endsWith(".js") && e.startTime < n.loadEventEnd).reduce((a, e) => a + e.decodedBodySize, 0);
          const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
          const after = (window.__long || []).filter((x) => x > fcp);
          return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, fcp, last: after.length ? Math.max(...after) : 0, js, html: n.decodedBodySize };
        })()`);
        ttfb.push(t.ttfb);
        js = t.js;
        html = t.html;
        tti.push(Math.max(t.dcl, t.last));
        // Navigate away from this screen to the next one through its rail link.
        const target = SCREENS[(SCREENS.indexOf(screen) + 1) % SCREENS.length]!;
        const before = await p.evaluate<string>(`document.querySelector("h1")?.textContent || ""`);
        const clicked = Date.now();
        await p.evaluate(`(() => {
          const a = [...document.querySelectorAll("a")].find((x) => new URL(x.href, location.href).pathname === "/${target}");
          a.click();
          return true;
        })()`);
        await until(
          p.evaluate,
          `(document.querySelector("h1")?.textContent || "") !== ${JSON.stringify(before)}`,
        );
        feedback.push(Date.now() - clicked);
        await until(
          p.evaluate,
          `location.pathname === "/${target}" && !document.querySelector("[aria-busy=true].screen") && ${TITLES[target]}.test(document.querySelector("h1")?.textContent || "") && document.readyState !== "loading"`,
        );
        await p.evaluate("new Promise((r) => requestAnimationFrame(() => r(true)))");
        nav.push(Date.now() - clicked);
      }
      rows.push({
        screen,
        ttfb: median(ttfb),
        tti: median(tti),
        feedback: median(feedback),
        nav: median(nav),
        js,
        html,
      });
    }
    await p.close();
  } finally {
    await browser.close();
  }
  console.log(
    "screen      TTFB ms   TTI ms   next: feedback ms   next: content ms   JS kB (first load)   HTML kB   (median of " +
      runs +
      ")",
  );
  for (const r of rows)
    console.log(
      r.screen.padEnd(11),
      String(Math.round(r.ttfb)).padStart(7),
      String(Math.round(r.tti)).padStart(8),
      String(Math.round(r.feedback)).padStart(19),
      String(Math.round(r.nav)).padStart(18),
      String(Math.round(r.js / 1024)).padStart(20),
      String(Math.round(r.html / 1024)).padStart(9),
    );
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) await main();
