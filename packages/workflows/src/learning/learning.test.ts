// https://vitest.dev/api/
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createOfflineRunner, DEFAULT_BUDGET, notesForRole } from "@studio/agents";
import { DAY, HOUR, ManualClock, type PublishMode, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  applyVideoEvent,
  ensureAccount,
  getVideoPosition,
  observations,
  type Db,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { pipelineActivities } from "../pipeline/activities";
import { createRuntime } from "../runtime";
import { runLearning } from "./activities";
import { startExperiment, type ExperimentPlan } from "./experiments";
import { slotAdvice, weeklyReport } from "./report";
import type { StatsReader } from "./types";

const scope = { brandId: DEMO_BRAND_ID, mode: "dry_run" } as const;
const first = Date.parse("2026-12-07T03:00:00Z");

async function publish(db: Db, n: number, both = false, mode: PublishMode = "dry_run") {
  const id = await createVideoAt(db, "scheduled", { topic: "Tech story " + n });
  for (const platform of ["youtube", "instagram"] as const) {
    if (!both && platform === "instagram") continue;
    const account = await ensureAccount(db, scope.brandId, platform, mode);
    if (mode === "live")
      await db.query("UPDATE accounts SET status='active' WHERE id=$1", [account.id]);
    const time = new Date(first + n * DAY + (platform === "instagram" ? HOUR : 0));
    await db.query(
      `INSERT INTO publications(video_id,account_id,platform,slot_at,published_at,status,platform_post_id,idempotency_key,style_version,mode)
      VALUES ($1,$2,$3,$4,$4,'confirmed',$5,$6,'news-v1',$7)`,
      [id, account.id, platform, time, String(n), id + platform, mode],
    );
  }
  await applyVideoEvent(db, id, { type: "publish_confirmed" }, { actor: "test" });
  return id;
}

async function setup(mode: PublishMode = "dry_run") {
  const db = await createTestDb();
  const clock = new ManualClock(new Date(first));
  const rt = await createRuntime({ PUBLISH_MODE: mode }, { db, clock });
  const root = await mkdtemp(join(tmpdir(), "learning-"));
  let calls = 0;
  const publisher: StatsReader = {
    mode,
    stats(_account, id) {
      calls++;
      return Promise.resolve({ views: 100 + Number(id), likes: 20 - Number(id), comments: 2 });
    },
  };
  return {
    rt,
    clock,
    db,
    root,
    tick: () => runLearning(rt, publisher, scope.brandId, root),
    calls: () => calls,
    async close() {
      await db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

it("collects once per age and waits for both actual seven-day checkpoints", async () => {
  const s = await setup();
  try {
    const id = await publish(s.db, 0, true);
    for (const age of [0, 23, 24, 25, 72, 73, 168, 169]) {
      s.clock.set(new Date(first + age * HOUR));
      await s.tick();
      if (age === 0) {
        const topics = await readFile(
          join(s.root, ".studio/brain/demo/dry_run/topics-covered.md"),
          "utf8",
        );
        expect(topics).toContain("Tech story 0");
        const report = await weeklyReport(s.rt, "demo", undefined, s.root);
        expect(report).toContain("youtube — 1 post, views unavailable");
        expect(report).toContain("instagram — 0 posts");
      }
      const count = s.calls();
      await s.tick();
      expect(s.calls()).toBe(count);
      expect((await getVideoPosition(s.db, id)).state).toBe(age === 169 ? "measured" : "published");
    }
    expect(s.calls()).toBe(6);
    for (const age of ["24h", "72h", "7d"] as const)
      expect(await observations(s.db, scope, age)).toHaveLength(2);
    expect(
      (await readFile(join(s.root, ".studio/brain/demo/dry_run/topics-covered.md"), "utf8")).split(
        id,
      ),
    ).toHaveLength(2);
  } finally {
    await s.close();
  }
});

it("reports fourteen simulated publication days, compares slots, and isolates live feedback", async () => {
  const s = await setup();
  const { db, rt, root, clock } = s;
  try {
    const videos: VideoId[] = [];
    for (let n = 0; n < 14; n++) videos.push(await publish(db, n));
    const plan: ExperimentPlan = {
      ...scope,
      platform: "youtube",
      metric: "views",
      variable: "hook_style",
      arms: [
        { label: "question", videos: videos.slice(0, 5) },
        { label: "number", videos: videos.slice(5, 10) },
      ],
    };
    expect(await startExperiment(db, plan, clock.now())).toBeTruthy();
    expect(await startExperiment(db, { ...plan, variable: "length" }, clock.now())).toBeNull();
    for (let day = 1; day <= 20; day++) {
      clock.set(new Date(first + day * DAY));
      await s.tick();
      if (day === 15) {
        expect((await db.query("SELECT result FROM learning_experiments")).rows).toEqual([
          { result: null },
        ]);
        expect((await db.query("SELECT * FROM lessons")).rows).toHaveLength(0);
      }
    }
    await s.tick();
    expect(s.calls()).toBe(42);
    const matureReport = await weeklyReport(rt, "demo", undefined, root);
    expect(matureReport).toContain("number led on median 7-day views");
    expect(matureReport).toContain("median 7-day views grew");
    expect((await db.query("SELECT result FROM learning_experiments")).rows).toMatchObject([
      { result: { winner: "number" } },
    ]);
    const report = await weeklyReport(rt, "demo", "2026-W51", root);
    expect(report).toContain("7 posts, 770 views");
    expect(report).toContain("views · 103 → 110");
    expect(report).toContain("likes · 17 → 10");
    expect(report).toContain("Keep configured slots");
    expect(
      await readFile(join(root, ".studio/brain/demo/dry_run/reports/2026-W51.md"), "utf8"),
    ).toBe(report + "\n");
    expect(await readFile(join(root, ".studio/brain/demo/dry_run/lessons.md"), "utf8")).toContain(
      "from 102 to 107",
    );
    expect((await db.query("SELECT * FROM lessons WHERE status='active'")).rows).toHaveLength(0);
    expect(
      (await db.query("SELECT * FROM agent_runs WHERE role='performance_analyst'")).rows,
    ).toHaveLength(5);
    const live = await weeklyReport(
      { ...rt, config: { ...rt.config, publishMode: "live" } },
      "demo",
      "2026-W51",
      root,
    );
    expect(live).toContain("youtube — 0 posts");
    expect(live).not.toContain("770");
    await expect(weeklyReport(rt, "demo", "2025-W53", root)).rejects.toThrow("Invalid ISO");
    const rows = await observations(db, scope, "7d");
    const advice = (sample: typeof rows) => slotAdvice(sample, scope, "youtube", "Asia/Kolkata");
    expect(advice(rows.slice(0, 9))).toContain("Keep configured slots");
    const other = rows.map((r) => ({
      ...r,
      videoId: ("other-" + r.videoId) as VideoId,
      published: new Date(+r.published + HOUR),
      captured: new Date(+r.captured + HOUR),
      stats: { views: 10 },
    }));
    expect(advice([...rows, ...other])).toContain(
      "08:00–08:59 Asia/Kolkata. Median 7-day views 106.5 (n=14, range 100–113)",
    );
  } finally {
    await s.close();
  }
});

it("makes live feedback readable by both roles and repairs a lost note without repeating the agent", async () => {
  // Use the live database partition with an injected counter stub and the offline agent.
  const s = await setup("live");
  try {
    for (let day = 0; day < 10; day++) await publish(s.db, day, false, "live");
    for (let day = 1; day <= 16; day++) {
      s.clock.set(new Date(first + day * DAY));
      await s.tick();
    }
    const note = join(s.root, "demo/lessons.md");
    const body = await readFile(note, "utf8");
    expect(body).toContain("median 7-day views grew");
    await rm(note);
    await s.tick();
    expect(await readFile(note, "utf8")).toBe(body);
    for (const role of ["editor_in_chief", "writer"] as const) {
      const notes = await notesForRole(role, "demo", s.root);
      expect(notes.find((n) => n.id === "demo/lessons")?.body).toBe(body);
      if (role === "editor_in_chief")
        expect(notes.find((n) => n.id === "demo/topics-covered")?.body).toContain("Tech story 9");
    }
    expect(
      (await s.db.query("SELECT * FROM agent_runs WHERE role='performance_analyst'")).rows,
    ).toHaveLength(1);
  } finally {
    await s.close();
  }
});

it.each(["quota", "auth"])(
  "isolates a %s fault without retrying the same account",
  async (kind) => {
    const s = await setup();
    try {
      await publish(s.db, 0, true);
      await publish(s.db, 1, true);
      const youtube = await ensureAccount(s.db, scope.brandId, "youtube", scope.mode);
      let attempts = 0;
      const reader: StatsReader = {
        mode: scope.mode,
        stats(account) {
          if (account === youtube.id) {
            attempts++;
            throw Object.assign(new Error(kind), { kind });
          }
          return Promise.resolve({ likes: 1 });
        },
      };
      s.clock.set(new Date(first + 49 * HOUR));
      await runLearning(s.rt, reader, scope.brandId, s.root);
      expect(attempts).toBe(1);
      expect((await observations(s.db, scope, "24h")).map((r) => r.platform)).toEqual([
        "instagram",
        "instagram",
      ]);
      if (kind === "auth") {
        await runLearning(s.rt, reader, scope.brandId, s.root);
        expect(attempts).toBe(1);
        expect(
          (await s.db.query("SELECT * FROM alerts WHERE kind='account_paused'")).rows,
        ).toHaveLength(1);
        expect(await weeklyReport(s.rt, "demo", undefined, s.root)).toContain(
          "paused youtube account",
        );
      }
    } finally {
      await s.close();
    }
  },
);

it("counts no views from a reading that has not happened yet", async () => {
  const s = await setup();
  try {
    await publish(s.db, 0);
    await publish(s.db, 1);
    for (const day of [1, 2]) {
      s.clock.set(new Date(first + day * DAY));
      await s.tick();
    }
    // Read back at a moment before the second post and its reading.
    s.clock.set(new Date(first + DAY - HOUR));
    expect(await weeklyReport(s.rt, "demo", undefined, s.root)).toContain(
      "youtube — 1 post, views unavailable",
    );
    s.clock.set(new Date(first + DAY));
    expect(await weeklyReport(s.rt, "demo", undefined, s.root)).toContain(
      "youtube — 2 posts, 100 views across 1 post",
    );
  } finally {
    await s.close();
  }
});

it("never backfills a missed age or compares late counters with on-time samples", async () => {
  const s = await setup();
  try {
    await publish(s.db, 0);
    await publish(s.db, 1);
    s.clock.set(new Date(first + 72 * HOUR));
    await s.tick();
    expect((await observations(s.db, scope, "72h")).map((r) => r.stats.views)).toEqual([100]);
    expect((await observations(s.db, scope, "24h")).map((r) => r.stats.views)).toEqual([101]);
    expect(await weeklyReport(s.rt, "demo", undefined, s.root)).toContain(
      "2 posts, views unavailable",
    );
  } finally {
    await s.close();
  }
});

it("alerts once on a budget stop and resumes the same evidence batch next UTC day", async () => {
  const s = await setup();
  try {
    for (let n = 0; n < 10; n++) await publish(s.db, n);
    const original = s.rt.agents;
    s.rt.agents = createOfflineRunner({
      db: s.db,
      clock: s.clock,
      budget: { ...DEFAULT_BUDGET, maxTokensPerBrandDay: 0 },
    });
    for (let day = 7; day <= 16; day++) {
      s.clock.set(new Date(first + day * DAY));
      await s.tick();
    }
    expect((await s.tick()).analysis.stopped).toBe("over_budget");
    expect(
      (await s.db.query("SELECT * FROM alerts WHERE kind='learning_stopped'")).rows,
    ).toHaveLength(1);
    expect((await s.db.query("SELECT * FROM agent_runs")).rows).toHaveLength(1);
    s.rt.agents = original;
    s.clock.set(new Date(first + 17 * DAY));
    expect((await s.tick()).analysis.accepted).toBe(2);
  } finally {
    await s.close();
  }
});

it("keeps simulated learning and reports invisible to git status", async () => {
  const s = await setup();
  try {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: s.root, encoding: "utf8" });
    git("init", "-q");
    await copyFile(new URL("../../../../.gitignore", import.meta.url), join(s.root, ".gitignore"));
    const brain = join(s.root, "brain");
    await mkdir(brain);
    const status = () => git("status", "--porcelain", "--untracked-files=all");
    const before = status();
    const id = await publish(s.db, 0);
    await pipelineActivities(s.rt, { brainRoot: brain }).measureStage(id);
    await runLearning(s.rt, s.rt.publisher, scope.brandId, brain);
    await weeklyReport(s.rt, "demo", "2026-W50", brain);
    const folder = join(s.root, ".studio/brain/demo/dry_run");
    expect(await readFile(join(folder, "topics-covered.md"), "utf8")).toContain(id);
    expect(await readFile(join(folder, "reports/2026-W50.md"), "utf8")).toContain("youtube");
    expect(status()).toBe(before);
  } finally {
    await s.close();
  }
});
