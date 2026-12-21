import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkdir, writeFile, readdir } from "node:fs/promises";
import { it, expect, vi } from "vitest";
import { temporary } from "@studio/media/ffmpeg";
import { sampleInput, loadTokens } from "../index";
import { checkpoint, pictureHash } from "./checkpoint";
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

it("invalidates picture checkpoints on component and font changes", async () => {
  await temporary(async (dir) => {
    await mkdir(join(dir, "src"));
    await mkdir(join(dir, "public"));
    const component = join(dir, "src", "scene.tsx"),
      font = join(dir, "public", "font.woff2");
    await writeFile(component, "one");
    await writeFile(font, "font");
    const first = await pictureHash(dir);
    expect(await pictureHash(dir)).toBe(first);
    await writeFile(component, "two");
    const second = await pictureHash(dir);
    expect(second).not.toBe(first);
    await writeFile(font, "edit");
    expect(await pictureHash(dir)).not.toBe(second);
  });
});
