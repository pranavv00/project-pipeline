import { writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { DiskStore } from "@studio/storage";
import { loadTokens, sampleInput, sceneFrames } from "../src/index";
import { RENDER_SIZES, type AspectRatio } from "@studio/core";
import { renderProduction, retireScenes } from "../src/driver/index";
import { RenderTimeout } from "../src/driver/checkpoint";
import type { Job, Renderer } from "../src/driver/renderer";

const input = () =>
  sampleInput({
    aspect: "9:16",
    language: "en",
    captionStyle: "word_by_word",
    components: ["headline_card", "stat_callout", "end_card"],
    tokens: loadTokens("demo"),
    sceneMs: 1000,
  });

async function withStore(work: (store: DiskStore, cacheDir: string) => Promise<void>) {
  await temporary(async (dir) => {
    const store = new DiskStore(join(dir, "store"));
    const voice = join(dir, "voice.wav");
    // https://ffmpeg.org/ffmpeg-filters.html#sine
    await ffmpeg(["-f", "lavfi", "-i", "sine=frequency=220:duration=3", voice]);
    await store.putFile("voice.wav", voice);
    await work(store, join(dir, "cache"));
  });
}

it("kills a renderer that hangs mid-scene and leaves no partial file in the checkpoint cache", async () => {
  await withStore(async (store, cacheDir) => {
    const kill = vi.fn();
    const renderer: Renderer = {
      kill,
      run(job: Job) {
        // Only the deliberately hung job should race the timer, never filesystem latency.
        if (job.kind === "bundle" || job.kind === "close") return Promise.resolve();
        if (job.index === 1) {
          writeFileSync(job.output, "half a scene");
          return new Promise<void>(() => {});
        }
        writeFileSync(job.output, "frames");
        return Promise.resolve();
      },
    };
    await expect(
      renderProduction(
        { inputs: [input()], audioKey: "voice.wav", prefix: "p", store, cacheDir, timeoutMs: 50 },
        renderer,
      ),
    ).rejects.toBeInstanceOf(RenderTimeout);
    expect(kill).toHaveBeenCalled();
    // Scene 0 (video and still) is checkpointed; the hung scene left nothing behind.
    expect(await readdir(cacheDir)).toHaveLength(2);
  });
});

it("resumes after a crash without re-rendering finished scenes", async () => {
  await withStore(async (store, cacheDir) => {
    const jobs: string[] = [];
    let crash = true;
    const kill = vi.fn();
    const renderer: Renderer = {
      kill,
      run(job: Job) {
        if (job.kind === "bundle" || job.kind === "close") return Promise.resolve();
        jobs.push(job.kind + job.index);
        if (crash && job.index === 2) return Promise.reject(new Error("browser crashed"));
        writeFileSync(job.output, "frames");
        return Promise.resolve();
      },
    };
    const request = { inputs: [input()], audioKey: "voice.wav", prefix: "p", store, cacheDir };
    await expect(renderProduction(request, renderer)).rejects.toThrow("browser crashed");
    expect(kill).toHaveBeenCalledOnce();
    crash = false;
    jobs.length = 0;
    // The placeholder clips cannot be joined, so the second run stops at concat.
    await renderProduction(request, renderer).catch(() => undefined);
    expect(jobs).toEqual(["video2", "still2"]);
  });
});

it("after a finished render, draws again only the scene a repair changed, in each shape", async () => {
  await withStore(async (store, cacheDir) => {
    const jobs: string[] = [];
    // Substitute only the pixels, so the driver joins, mixes and preflights real files.
    const renderer: Renderer = {
      kill: vi.fn(),
      async run(job: Job) {
        if (job.kind === "bundle" || job.kind === "close") return;
        const { aspect, fps, scenes } = job.input;
        jobs.push(`${aspect} ${job.kind}${job.index}`);
        const { width, height } = RENDER_SIZES[aspect];
        const frames =
          job.kind === "still" ? 1 : sceneFrames(scenes[job.index]!, fps).durationInFrames;
        const source = `color=size=${width}x${height}:rate=${fps}`;
        const speed = job.kind === "video" ? ["-preset", "ultrafast"] : [];
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          source,
          "-frames:v",
          String(frames),
          ...speed,
          job.output,
        ]);
      },
    };
    const shapes: AspectRatio[] = ["9:16", "16:9"];
    const plan = (aspect: AspectRatio) =>
      sampleInput({
        aspect,
        language: "en",
        captionStyle: "word_by_word",
        components: ["headline_card", "stat_callout", "end_card"],
        tokens: loadTokens("demo"),
        sceneMs: 1000,
        transitions: false,
      });
    let attempt = 0;
    async function render(inputs: ReturnType<typeof plan>[], videoId = "v1", redraw?: string) {
      jobs.length = 0;
      const prefix = `videos/${videoId}/production/${attempt++}`;
      await renderProduction(
        { inputs, audioKey: "voice.wav", prefix, store, cacheDir, redraw },
        renderer,
      );
      return [...jobs];
    }
    const every = (aspect: AspectRatio) =>
      [0, 1, 2].flatMap((i) => [`${aspect} video${i}`, `${aspect} still${i}`]);
    const both = shapes.flatMap(every);

    expect(await render([plan("9:16")])).toEqual(every("9:16"));
    // New dimensions reuse nothing.
    expect(await render([plan("16:9")])).toEqual(every("16:9"));
    expect(await render(shapes.map(plan))).toEqual([]);
    // A send-back that keeps the plan draws everything once more, then resumes from that.
    expect(await render(shapes.map(plan), "v1", "repair-7")).toEqual(both);
    expect(await render(shapes.map(plan), "v1", "repair-7")).toEqual([]);

    const repaired = shapes.map(plan);
    for (const { scenes } of repaired) scenes[1]!.props = { ...scenes[1]!.props, label: "Fixed" };
    expect(await render(repaired)).toEqual(
      shapes.flatMap((aspect) => [`${aspect} video1`, `${aspect} still1`]),
    );

    const restyled = shapes.map(plan);
    for (const { tokens } of restyled) tokens.colors.accent = "#123456";
    expect(await render(restyled)).toEqual(both);
    const recaptioned = shapes.map((aspect) => ({
      ...plan(aspect),
      captionStyle: "phrase_block" as const,
    }));
    expect(await render(recaptioned)).toEqual(both);

    expect(await render(shapes.map(plan), "v2")).toEqual(both);
    await retireScenes("v1", cacheDir);
    expect(await render(shapes.map(plan), "v2")).toEqual([]);
    expect(await render(shapes.map(plan))).toEqual(both);
  });
}, 300_000);
