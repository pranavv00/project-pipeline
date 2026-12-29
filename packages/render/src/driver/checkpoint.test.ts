import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { mkdir, writeFile, readdir, utimes } from "node:fs/promises";
import { it, expect, vi } from "vitest";
import { temporary } from "@studio/media/ffmpeg";
import { sampleInput, loadTokens } from "../index";
import { checkpoint, pictureHash, sceneOwner, sweepScenes } from "./checkpoint";
import type { Renderer } from "./renderer";

const fixture = () =>
  sampleInput({
    aspect: "9:16",
    language: "en",
    captionStyle: "word_by_word",
    components: ["headline_card", "end_card"],
    tokens: loadTokens("demo"),
  });

// https://vitest.dev/api/test
it("resumes a crashed scene without using partial output or redoing finished work", async () => {
  await temporary(async (dir) => {
    const input = fixture();
    const calls: string[] = [];
    let crash = true;
    const renderer: Renderer = {
      kill: vi.fn(),
      run(job) {
        if (job.kind === "video" || job.kind === "still") {
          calls.push(job.kind + job.index);
          writeFileSync(job.output, "frames");
          if (job.index === 1 && crash) return Promise.reject(new Error("crash"));
        }
        return Promise.resolve();
      },
    };
    async function run() {
      for (const [index] of input.scenes.entries())
        await checkpoint(renderer, input, index, dir, 1000);
    }
    await expect(run()).rejects.toThrow("crash");
    expect(await readdir(dir)).toHaveLength(2);
    crash = false;
    await run();
    expect(calls).toEqual(["video0", "still0", "video1", "video1", "still1"]);
    calls.length = 0;
    input.scenes[1]!.props = { cta: "New ending" };
    await run();
    expect(calls).toEqual(["video1", "still1"]);
  });
});

it("kills a renderer that never settles and leaves no reusable file", async () => {
  await temporary(async (dir) => {
    const kill = vi.fn();
    const renderer: Renderer = { kill, run: () => new Promise(() => {}) };
    await expect(checkpoint(renderer, fixture(), 0, dir, 20)).rejects.toThrow("video timed out");
    expect(kill).toHaveBeenCalledOnce();
    expect(await readdir(dir)).toEqual([]);
  });
});

it("redraws a montage when a scene it quotes changes, and no other later scene", async () => {
  await temporary(async (dir) => {
    const input = sampleInput({
      aspect: "9:16",
      language: "en",
      captionStyle: "word_by_word",
      components: ["headline_card", "end_card", "flash_montage"],
      tokens: loadTokens("demo"),
      transitions: false,
    });
    const calls: string[] = [];
    const renderer: Renderer = {
      kill: vi.fn(),
      run(job) {
        if (job.kind === "video") calls.push(job.input.scenes[job.index]!.component);
        if ("output" in job) writeFileSync(job.output, "frames");
        return Promise.resolve();
      },
    };
    async function run() {
      calls.length = 0;
      for (const [index] of input.scenes.entries())
        await checkpoint(renderer, input, index, dir, 1000, "fp");
      return [...calls];
    }
    expect(await run()).toEqual(["headline_card", "end_card", "flash_montage"]);
    input.scenes[0]!.props = { ...input.scenes[0]!.props, headline: "Changed" };
    expect(await run()).toEqual(["headline_card", "flash_montage"]);
  });
});

it("sweeps scenes unused for a week and keeps recent, reused and unrelated files", async () => {
  await temporary(async (dir) => {
    const renderer: Renderer = {
      kill: vi.fn(),
      run(job) {
        if ("output" in job) writeFileSync(job.output, "frames");
        return Promise.resolve();
      },
    };
    const day = 24 * 60 * 60 * 1000;
    const input = fixture();
    const reused = await checkpoint(renderer, input, 0, dir, 1000, "fp", sceneOwner("held"));
    const unused = await checkpoint(renderer, input, 1, dir, 1000, "fp", sceneOwner("dropped"));
    const partial = join(dir, randomUUID() + ".mp4");
    const unrelated = join(dir, "notes.mp4");
    await writeFile(partial, "half");
    await writeFile(unrelated, "mine");
    const old = new Date(Date.now() - 6 * day);
    for (const name of await readdir(dir)) await utimes(join(dir, name), old, old);
    await sweepScenes(dir);
    expect(await readdir(dir)).toHaveLength(6);

    await checkpoint(renderer, input, 0, dir, 1000, "fp", sceneOwner("held"));
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * day });
    try {
      await sweepScenes(dir);
    } finally {
      vi.useRealTimers();
    }
    const left = (await readdir(dir)).map((name) => join(dir, name));
    expect(left.sort()).toEqual([reused.video, reused.still, unrelated].sort());
    expect(left).not.toContain(unused.video);
    await expect(sweepScenes(join(dir, "missing"))).resolves.toBeUndefined();
  });
});

it("invalidates picture checkpoints when code, fonts, core timing or a package changes", async () => {
  await temporary(async (dir) => {
    const files = {
      component: "src/scene.tsx",
      font: "public/font.woff2",
      timing: "node_modules/@studio/core/src/scene.ts",
      remotion: "node_modules/remotion/package.json",
      patch: "remotion-renderer.patch",
    };
    for (const file of Object.values(files)) {
      await mkdir(dirname(join(dir, file)), { recursive: true });
      await writeFile(join(dir, file), "one");
    }
    await writeFile(join(dir, "package.json"), '{"dependencies":{"remotion":"^4.0.0"}}');
    let before = await pictureHash(dir);
    expect(await pictureHash(dir)).toBe(before);
    for (const file of Object.values(files)) {
      await writeFile(join(dir, file), "two");
      const after = await pictureHash(dir);
      expect(after, file).not.toBe(before);
      before = after;
    }
  });
});

it("invalidates picture checkpoints when the browser updates in place", async () => {
  await temporary(async (dir) => {
    const browser = join(dir, "chrome");
    await writeFile(browser, "158");
    vi.stubEnv("REMOTION_BROWSER_EXECUTABLE", browser);
    try {
      const before = await pictureHash();
      expect(await pictureHash()).toBe(before);
      await writeFile(browser, "version 159");
      expect(await pictureHash()).not.toBe(before);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
