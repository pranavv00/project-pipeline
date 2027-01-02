import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { DiskStore } from "@studio/storage";
import { systemClock } from "@studio/core";
import {
  applyVideoEvent,
  DEMO_BRAND_ID,
  ensureAccount,
  forWorkspace,
  LOCAL_OWNER_USER_ID,
  LOCAL_WORKSPACE_ID,
  migrate,
  openEmbedded,
  recordScoutPoll,
  saveArtifact,
  seedDemo,
  setVideoProgress,
} from "@studio/db";
import { createVideoAt, recordTestReview } from "@studio/db/testing";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
async function seed(dir: string) {
  const embedded = await openEmbedded(dir);
  const db = forWorkspace(embedded, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID);
  try {
    await migrate(embedded);
    await seedDemo(db);
    const now = systemClock.now();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
    const id = await createVideoAt(db, "packaged", { topic: "Review the compiler release" });
    const { artifact } = await saveArtifact(db, {
      videoId: id,
      kind: "thumbnail",
      storageKey: "test.png",
      createdBy: "test",
    });
    await recordTestReview(db, id);
    await applyVideoEvent(
      db,
      id,
      { type: "escalated", reason: "awaiting_approval" },
      { actor: "test", detail: "Check the benchmark source", at: now },
    );
    const work = await createVideoAt(db, "approved", { topic: "Compiler internals" });
    await setVideoProgress(db, {
      videoId: work,
      stage: "writer",
      activity: "Checking the release notes",
      at: now,
    });
    await ensureAccount(db, DEMO_BRAND_ID, "youtube", "dry_run");
    await recordScoutPoll(db, DEMO_BRAND_ID, day, {
      source: "rss",
      startedAt: now,
      finishedAt: now,
      status: "ok",
      fetched: 87,
      newItems: 31,
      refreshedItems: 56,
      errorCategory: null,
    });
    return artifact.id;
  } finally {
    await embedded.close();
  }
}

async function smoke(dir: string) {
  const objects = join(dir, "objects");
  const database = join(dir, "db");
  const thumbnail = await seed(database);
  await new DiskStore(objects).put("test.png", png);
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const addr = socket.address();
  if (!addr || typeof addr === "string") throw new Error("No port");
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  const url = "http://127.0.0.1:" + addr.port;
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(addr.port)],
    {
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        STUDIO_EMBEDDED_DIR: database,
        STUDIO_OBJECT_DIR: objects,
        S3_ENDPOINT: "",
        DATABASE_URL: "",
        PUBLISH_MODE: "dry_run",
        DASHBOARD_PASSPHRASE: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  const closed = once(child, "exit");
  // Without a passphrase the server prints a sign-in link, which sets the session cookie.
  let printed = "";
  child.stdout.on("data", (chunk: Buffer) => {
    process.stdout.write(chunk);
    printed += chunk.toString();
  });
  try {
    for (let i = 0; i < 200 && !/session\?key=\S+/.test(printed); i++) await delay(150);
    const link = /(http\S+\/session\?key=\S+)/.exec(printed)?.[1];
    if (!link) throw new Error("The server printed no sign-in link");
    const anonymous = await fetch(url + "/today", { redirect: "manual" });
    if (anonymous.status !== 401 && anonymous.status !== 303)
      throw new Error("Expected /today to ask for a session, got " + anonymous.status);
    const signed = await fetch(link, { redirect: "manual" });
    const cookie = signed.headers.get("set-cookie")?.split(";")[0] ?? "";
    if (signed.status !== 303 || !cookie) throw new Error("The sign-in link set no session");
    console.log("PASS /session?key · anonymous refused, the printed link signs in");
    const routes: Record<string, string[]> = {
      "/": ["Check the benchmark source", "Approve video"],
      "/today": ["1 being made", "Review the compiler release", "Rest of today"],
      "/autopilot": [
        "No ideas today",
        "From 87 items read in 1 source",
        "Reading recorded samples",
      ],
      "/brain?note=demo%2Fniche": [
        "demo/niche.md",
        "Every brand",
        "What we learned",
        "simulated platforms",
      ],
      "/clip": ["Turn a clip into a reel"],
      "/shorts": ["Shorts from a long video"],
      "/podcast": ["Show whoever is talking", "Choose a recording"],
      "/styles": ["News in 24 hours", "Explainer with charts", "Looks for your own footage"],
      "/controller": [
        "How much runs without you",
        "0 of 1 posted today",
        "Not connected",
        "Ask when unsure",
      ],
      "/accounts": ["1 of 2 channels connected", "YouTube uploads", "PUBLISH_MODE=live"],
      "/accounts?result=expired": ["already used, is older than ten minutes"],
    };
    for (const [path, checks] of Object.entries(routes)) {
      let response: Response | undefined;
      for (let i = 0; i < 60 && !response && child.exitCode === null; i++) {
        response = await fetch(url + path, {
          headers: { cookie },
          signal: AbortSignal.timeout(30000),
        }).catch(() => undefined);
        if (!response) await delay(150);
      }
      if (!response?.ok) throw new Error(path + " HTTP " + response?.status);
      const html = await response.text();
      if (html.includes("data-dgst=") || html.includes("<!--$!-->"))
        throw new Error(path + " failed during server rendering");
      const visible = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
        .replace(/<!--.*?-->/g, "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ");
      // A recording belongs to no brand, so its screen names none.
      const brand = ["/clip", "/shorts", "/podcast"].includes(path) ? [] : ["Tech in 24"];
      for (const check of ["DRY RUN", "Pause all publishing", ...brand, ...checks]) {
        if (!visible.includes(check))
          throw new Error(path + " missing " + check + " in " + visible.slice(0, 1000));
      }
      console.log("PASS", path, checks.join(" · "));
    }
    const media = await fetch(url + "/media/" + thumbnail, { headers: { cookie } });
    if (
      !media.ok ||
      media.headers.get("content-type") !== "image/jpeg" ||
      Buffer.from(await media.arrayBuffer()).readUInt16BE() !== 0xffd8
    )
      throw new Error("Incorrect thumbnail");
    const denied = await fetch(url + "/media/" + DEMO_BRAND_ID, { headers: { cookie } });
    if (denied.status !== 404) throw new Error("Expected a non-media ID to be refused");
    console.log("PASS /media/[id] · seeded thumbnail and non-media ID refused");
    const callback = await fetch(url + "/oauth/callback?state=forged&code=x", {
      method: "POST",
      headers: { origin: url, cookie },
      redirect: "manual",
    });
    if (callback.status !== 303 || callback.headers.get("location") !== "/accounts?result=expired")
      throw new Error("Expected an unknown OAuth state to be refused");
    const start = await fetch(url + "/oauth/start", {
      method: "POST",
      headers: { cookie },
      redirect: "manual",
      body: new URLSearchParams({ brand: DEMO_BRAND_ID, platform: "youtube" }),
    });
    if (start.status !== 403)
      throw new Error("Expected a start without a same-origin header to be refused");
    console.log(
      "PASS /oauth/callback and /oauth/start · forged state and cross-site start refused",
    );
  } finally {
    child.kill();
    await closed;
  }
}
const dir = await mkdtemp(join(tmpdir(), "studio-dashboard-"));
try {
  await smoke(dir);
} finally {
  await rm(dir, { force: true, recursive: true });
}
