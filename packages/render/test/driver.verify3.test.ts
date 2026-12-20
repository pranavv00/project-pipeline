import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ffmpeg, temporary } from "../../media/src/ffmpeg/run";
import { DiskStore } from "../../storage/src/index";
import { loadTokens, sampleInput } from "../src/index";
import { renderProduction } from "../src/driver/index";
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
      async run(job: Job) {
        if (job.kind === "bundle" || job.kind === "close") return;
        if (job.index === 1) {
          await writeFile(job.output, "half a scene");
          return new Promise(() => {});
        }
        await writeFile(job.output, "frames");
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
      async run(job: Job) {
        if (job.kind === "bundle" || job.kind === "close") return;
        jobs.push(job.kind + job.index);
        if (crash && job.index === 2) throw new Error("browser crashed");
        await writeFile(job.output, "frames");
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
