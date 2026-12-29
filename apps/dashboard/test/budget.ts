// The JavaScript budget per screen, checked against a running production build. It reads each
// screen's HTML, fetches every script that page loads before it is interactive (not the
// nomodule polyfills, not code fetched later on demand), and sums the bytes as gzip sends them.
// Exits 1 when any screen is over its budget.
//
//   pnpm --filter @studio/dashboard build && pnpm --filter @studio/dashboard start -p 3210 &
//   node --import tsx test/budget.ts --base http://127.0.0.1:3210
import { gzipSync } from "node:zlib";

/** Budgets in kB of gzip, set from the measured build plus a little headroom. */
export const BUDGET_KB: Record<string, number> = {
  today: 170,
  autopilot: 158,
  results: 158,
  clip: 158,
  shorts: 158,
  podcast: 158,
  brain: 158,
  styles: 158,
  controller: 158,
  accounts: 158,
};

/** The scripts a page loads up front, and their gzip size in bytes. */
export async function firstLoad(base: string, path: string) {
  const response = await fetch(base + path, { redirect: "manual" });
  if (!response.ok) throw new Error(path + " returned HTTP " + response.status);
  const html = await response.text();
  const srcs = [...html.matchAll(/<script\b([^>]*)>/g)]
    .filter((m) => !/\bnomodule\b/i.test(m[1]!))
    .map((m) => /\bsrc="([^"]+)"/.exec(m[1]!)?.[1])
    .filter((s): s is string => !!s);
  let bytes = 0;
  for (const src of new Set(srcs)) {
    const body = Buffer.from(await (await fetch(new URL(src, base))).arrayBuffer());
    bytes += gzipSync(body, { level: 6 }).length;
  }
  return { scripts: new Set(srcs).size, bytes };
}

async function main() {
  const i = process.argv.indexOf("--base");
  const base = i > 0 ? process.argv[i + 1]! : "http://127.0.0.1:3210";
  let over = 0;
  console.log("screen       scripts   gzip kB   budget kB");
  for (const [screen, budget] of Object.entries(BUDGET_KB)) {
    const { scripts, bytes } = await firstLoad(base, "/" + screen);
    const kb = bytes / 1024;
    if (kb > budget) over++;
    console.log(
      screen.padEnd(12),
      String(scripts).padStart(7),
      kb.toFixed(1).padStart(9),
      String(budget).padStart(11),
      kb > budget ? "  OVER" : "",
    );
  }
  if (over) {
    console.error(over + " screen(s) over budget");
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith("budget.ts")) await main();
