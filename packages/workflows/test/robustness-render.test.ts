// https://vitest.dev/api/test
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { ChildProcess } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ManualClock, RENDER_SIZES } from "@studio/core";
import { getVideo, getVideoProgress } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { ffmpeg, temporary } from "../../media/src/ffmpeg/run";
import { renderProduction, type RenderRequest } from "../../render/src/driver/index";
import { remotionRenderer } from "../../render/src/driver/renderer";
import { allowRehearsalScripts } from "@studio/agents";
import { createRuntime, runProduction, type Runtime } from "../src/index";

async function studio(test: (rt: Runtime, cache: string) => Promise<void>) {
  await temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const rt = await createRuntime(
        {},
        { db, clock: new ManualClock("2026-12-21T08:00:00Z"), store: new DiskStore(dir) },
      );
      // These operator topics have no recorded script; rehearse one.
      allowRehearsalScripts(rt.agents);
      await test(rt, join(dir, "scenes"));
    } finally {
      await db.close();
    }
  });
}

it("resumes production at scene two after a crash without repeating the first clip or still", async () => {
  await studio(async (rt, cacheDir) => {
    const attempts: string[][] = [];
    const plans: RenderRequest["inputs"][number]["scenes"][] = [];
    const result = await runProduction(rt, {
      brandSlug: "demo",
      topic: "Testing a new coding assistant",
      cacheDir,
      retry: { attempts: 2, backoffMs: 0 },
      driver(request) {
        const calls: string[] = [];
        attempts.push(calls);
        plans.push(request.inputs[0]!.scenes);
        const first = request.inputs[0]!.aspect;
        return renderProduction(request, {
          kill() {},
          async run(job) {
            if (job.kind === "bundle" || job.kind === "close") return;
            const { input, index, output } = job;
            if (input.aspect === first) calls.push(job.kind + index);
            if (attempts.length === 1 && index === 1) throw new Error("scene worker crashed");
            // Substitute only the pixel source. The driver joins, mixes and preflights real files.
            // https://ffmpeg.org/ffmpeg-filters.html#color
            const { width, height } = RENDER_SIZES[input.aspect];
            const scene = input.scenes[index]!;
            const frames =
              Math.round((scene.endMs * input.fps) / 1000) -
              Math.round((scene.startMs * input.fps) / 1000);
            await ffmpeg([
              "-f",
              "lavfi",
              "-i",
              `${job.kind === "still" ? "testsrc2" : "color"}=size=${width}x${height}:rate=${input.fps}`,
              "-frames:v",
              job.kind === "still" ? "1" : String(frames),
              ...(job.kind === "video" ? ["-preset", "ultrafast"] : []),
              output,
            ]);
          },
        });
      },
    });
    if (result.state === "needs_human") throw new Error(result.detail);
    expect(await readdir(cacheDir)).toEqual([]);
    // Two attempts for the crashed plan. Only the frame repair starts a new render.
    expect(attempts).toHaveLength(3);
    expect(plans[1]).toEqual(plans[0]);
    expect(plans[2]).not.toEqual(plans[0]);
    expect(attempts[2]!.slice(0, 2)).toEqual(["video0", "still0"]);
    expect(attempts[0]).toEqual(["video0", "still0", "video1"]);
    expect(attempts[1]!.slice(0, 2)).toEqual(["video1", "still1"]);
    expect(attempts[1]).not.toContain("video0");
    expect(attempts[1]).not.toContain("still0");
  });
}, 120000);

it("kills a frozen Remotion worker and persists the timeout in operator progress", async () => {
  await studio(async (rt, cacheDir) => {
    // Observe only the synchronous fork of our own worker. Freeze it before browser startup.
    // https://nodejs.org/api/diagnostics_channel.html#child-process
    // https://nodejs.org/api/child_process.html#subprocesskillsignal
    let child: ChildProcess | undefined;
    function observe(message: unknown) {
      child = (message as { process: ChildProcess }).process;
    }
    subscribe("child_process", observe);
    const renderer = (() => {
      try {
        return remotionRenderer();
      } finally {
        unsubscribe("child_process", observe);
      }
    })();
    try {
      expect(child!.kill("SIGSTOP")).toBe(true);
      const result = await runProduction(rt, {
        brandSlug: "demo",
        topic: "A coding tool",
        cacheDir,
        retry: { attempts: 1, backoffMs: 0 },
        driver: (request) => renderProduction({ ...request, timeoutMs: 100 }, renderer),
      });
      await vi.waitFor(() => expect(child?.signalCode).toBe("SIGKILL"));
      const video = await getVideo(rt.db, result.videoId);
      expect(video).toMatchObject({ state: "needs_human", holdReason: "stage_failed" });
      expect(video?.stateDetail).toContain("bundle timed out after 100 ms");
      expect(await getVideoProgress(rt.db, result.videoId)).toMatchObject({
        stage: "needs_human",
        activity: video!.stateDetail,
      });
    } finally {
      renderer.kill();
    }
  });
}, 60000);
