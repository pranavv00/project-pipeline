// https://vitest.dev/api/test
import { join } from "node:path";
import { expect, it } from "vitest";
import { allowRehearsalScripts, createOfflineRunner, fixtureSources, type AgentRequest } from "@studio/agents";
import { createLogger, HOUR, ManualClock, RENDER_SIZES, RenderedVideo } from "@studio/core";
import { DEMO_BRAND_ID, getVideo, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { temporary, ffmpeg } from "../../media/src/ffmpeg/run";
import { stat } from "node:fs/promises";
import draft from "../../agents/fixtures/agents/packager/en_Kestrel_pricing-e8cfc0e419.json";
import pass from "../../agents/fixtures/agents/reviewer/How_Kestrel_changed_its_hosted_pricing-a98a6c8978-29a9409c.json";
import { demoOptions } from "../src/review/demo";
import {
  createRuntime,
  runLearning,
  runProduction,
  runPublishing,
  runResearch,
  runReview,
} from "../src/index";

const canary = "ya29.syntheticStudioToken123456789";
const secret =
  /Bearer\s+[\w.~+/-]{8,}|ya29\.|1\/\/[\w-]{20,}|EAA\w{20,}|IG[A-Z][\w-]{30,}|sk-[\w-]{16,}|AIza[\w-]{30,}|GOCSPX-|eyJ[\w-]+\.[\w-]+\.[\w-]+|syntheticStudioToken|(?:access_token|refresh_token|client_secret)=[\w-]+/i;

// https://www.postgresql.org/docs/current/functions-json.html
async function scan(db: Db) {
  const { rows } = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname='public'",
  );
  const populated: string[] = [];
  for (const { tablename } of rows) {
    expect(tablename).toMatch(/^[a-z_][a-z_0-9]*$/);
    const data = await db.query<{ body: string }>(
      `SELECT row_to_json(t)::text AS body FROM "${tablename}" t`,
    );
    if (data.rows.length) populated.push(tablename);
    for (const { body } of data.rows) expect(secret.test(body), tablename).toBe(false);
  }
  expect(populated).toEqual(
    expect.arrayContaining([
      "agent_runs",
      "reviews",
      "publications",
      "metrics",
      "accounts",
      "scout_polls",
      "artifacts",
    ]),
  );
}

it("scans agent requests, logs and every public table from research through measurement", async () => {
  await temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const clock = new ManualClock("2026-12-21T08:00:00Z");
      const logs: string[] = [];
      const log = createLogger((line) => logs.push(line)).child({
        authorization: "Bearer " + canary,
      });
      const store = new DiskStore(dir);
      const agents = createOfflineRunner({
        db,
        clock,
        script: {
          writer: [{ output: { invalid: canary } }],
          packager: [{ output: draft }],
          reviewer: [{ output: pass }],
        },
      });
      const requests: string[] = [];
      const rt = await createRuntime(
        {
          GOOGLE_OAUTH_CLIENT_ID: "fixture",
          GOOGLE_OAUTH_CLIENT_SECRET: canary,
          GOOGLE_OAUTH_REDIRECT_URI: "https://example.invalid/oauth",
        },
        {
          db,
          clock,
          store,
          log,
          agents: allowRehearsalScripts({
            mode: "fixture",
            run<T>(request: AgentRequest<T>) {
              requests.push(JSON.stringify(request));
              return agents.run(request);
            },
          }),
          sources: fixtureSources().map((s) =>
            s.kind === "reddit"
              ? {
                  ...s,
                  poll: () => {
                    throw new Error("Bearer " + canary);
                  },
                }
              : s,
          ),
        },
      );
      await db.exec("UPDATE brands SET autonomy_mode='automatic'");
      const day = await runResearch(rt, { brandSlug: "demo" });
      expect(day.sources).toContainEqual(
        expect.objectContaining({ source: "reddit", status: "failed" }),
      );
      const { videoId } = day.ideas.find((i) => i.status === "approved" && !/\d/.test(i.topic))!;

      // Simulate production with real four-second clips for the upload checks.
      const made = await runProduction(rt, {
        brandSlug: "demo",
        videoId,
        driver: async ({ inputs }) => {
          return Promise.all(
            inputs.map(async ({ scenes, aspect }) => {
              const portrait = aspect === "9:16";
              const storageKey = portrait ? "portrait.mp4" : "landscape.mp4";
              const still = storageKey + ".png";
              const file = join(dir, storageKey);
              const dimensions = portrait ? "270x480" : "480x270";
              await ffmpeg([
                "-f",
                "lavfi",
                "-i",
                "color=size=" + dimensions + ":rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000",
                "-t",
                "4",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                "-use_editlist",
                "0",
                file,
              ]);
              const sizeBytes = (await stat(file)).size;
              const { width, height } = RENDER_SIZES[aspect];
              // https://ffmpeg.org/ffmpeg-filters.html#testsrc2
              await ffmpeg([
                "-f",
                "lavfi",
                "-i",
                `testsrc2=size=${width}x${height}`,
                "-frames:v",
                "1",
                join(dir, still),
              ]);
              const video = RenderedVideo.parse({
                aspect,
                width: portrait ? 270 : 480,
                height: portrait ? 480 : 270,
                durationMs: 4000,
                fps: 30,
                sizeBytes,
                videoCodec: "h264",
                audioCodec: "aac",
                loudnessLufs: -14,
                storageKey,
                scenes: [{ sceneId: scenes[0]!.id, startMs: 0, endMs: 4000 }],
              });
              return { video, stills: scenes.map((s) => ({ sceneId: s.id, storageKey: still })) };
            }),
          );
        },
      });
      if (made.state === "needs_human") throw new Error(made.detail);
      expect(
        await runReview(rt, videoId, {
          ...demoOptions,
          readSource: () => Promise.resolve("Captured technology news"),
          inspect: () => Promise.resolve({ frames: [join(dir, "portrait.mp4.png")], quality: [] }),
        }),
      ).toMatchObject({ state: "reviewed" });
      expect(
        (
          await runPublishing(rt, videoId, (at) => {
            clock.set(new Date(at));
            return Promise.resolve(true);
          })
        ).state,
      ).toBe("published");
      const posted = +clock.now();
      for (const hours of [24, 72, 168]) {
        clock.set(new Date(posted + hours * HOUR));
        await runLearning(rt, rt.publisher, DEMO_BRAND_ID, join(dir, "brain"));
      }
      expect(await getVideo(db, videoId)).toMatchObject({ state: "measured" });
      expect((await db.query("SELECT * FROM metrics")).rows).toHaveLength(6);
      expect(
        (await db.query("SELECT * FROM agent_runs WHERE role='writer' AND status='schema_error'"))
          .rows,
      ).toHaveLength(1);
      expect(logs.join(" ")).toContain("[redacted]");
      expect(requests.length).toBeGreaterThan(10);
      expect(secret.test(canary)).toBe(true);
      expect(logs.some((line) => secret.test(line))).toBe(false);
      expect(requests.some((line) => secret.test(line))).toBe(false);
      await scan(db);
    } finally {
      await db.close();
    }
  });
}, 90000);
