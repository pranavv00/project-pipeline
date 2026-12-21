import type * as Fs from "node:fs";
import { writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { temporary } from "@studio/media/ffmpeg";
import { loadTokens, sampleInput } from "../src";
import { checkpoint } from "../src/driver/checkpoint";
import type { Renderer } from "../src/driver/renderer";
import { beatFrameRange } from "../src/reel/composition";

const mockOpenBrowser = vi.fn(() => Promise.resolve({ close: () => Promise.resolve() }));
vi.mock("@remotion/bundler", () => ({
  bundle: () => Promise.resolve("http://127.0.0.1:0/bundle"),
}));
vi.mock("@remotion/renderer", () => ({
  openBrowser: mockOpenBrowser,
  selectComposition: () => Promise.resolve({ id: "Thumbnail" }),
  renderStill: () => Promise.resolve(),
}));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof Fs>();
  return {
    ...real,
    existsSync: () => false,
  };
});

describe("verify4 render: checkpoint freshness, reel frame ranges, and thumbnail browser fallback", () => {
  it("invalidates scene 0 cache when scene 1 transition changes from fade to cut", async () => {
    await temporary(async (dir) => {
      const input = sampleInput({
        aspect: "9:16",
        language: "en",
        captionStyle: "word_by_word",
        components: ["headline_card", "end_card"],
        tokens: loadTokens("demo"),
      });
      input.scenes[1] = { ...input.scenes[1]!, transition: "fade" };
      const calls: string[] = [];
      const renderer: Renderer = {
        kill: vi.fn(),
        run(job) {
          calls.push(job.kind + ("index" in job ? String(job.index) : ""));
          if ("output" in job) writeFileSync(job.output, "frames");
          return Promise.resolve();
        },
      };
      await checkpoint(renderer, input, 0, dir, 1000, "fp");
      expect(calls).toEqual(["video0", "still0"]);
      calls.length = 0;
      const changed = structuredClone(input);
      changed.scenes[1] = { ...changed.scenes[1]!, transition: "cut" };
      await checkpoint(renderer, changed, 0, dir, 1000, "fp");
      expect(calls).toEqual(["video0", "still0"]);
    });
  });

  it("invalidates scene 1 cache when preceding scene props change across a non-cut transition", async () => {
    await temporary(async (dir) => {
      const input = sampleInput({
        aspect: "9:16",
        language: "en",
        captionStyle: "word_by_word",
        components: ["headline_card", "end_card"],
        tokens: loadTokens("demo"),
      });
      input.scenes[1] = { ...input.scenes[1]!, transition: "fade" };
      const calls: string[] = [];
      const renderer: Renderer = {
        kill: vi.fn(),
        run(job) {
          calls.push(job.kind + ("index" in job ? String(job.index) : ""));
          if ("output" in job) writeFileSync(job.output, "frames");
          return Promise.resolve();
        },
      };
      await checkpoint(renderer, input, 1, dir, 1000, "fp");
      expect(calls).toEqual(["video1", "still1"]);
      calls.length = 0;
      const changed = structuredClone(input);
      changed.scenes[0] = {
        ...changed.scenes[0]!,
        props: { ...changed.scenes[0]!.props, headline: "Changed!" },
      };
      await checkpoint(renderer, changed, 1, dir, 1000, "fp");
      expect(calls).toEqual(["video1", "still1"]);
    });
  });

  it("never duplicates a frame index across consecutive beats when a beat is under one frame", () => {
    const b1 = beatFrameRange({ sceneId: "B1", startMs: 0, endMs: 1000 }, 30, 60);
    const b2 = beatFrameRange({ sceneId: "B2", startMs: 1000, endMs: 1010 }, 30, 60);
    const b3 = beatFrameRange({ sceneId: "B3", startMs: 1010, endMs: 2000 }, 30, 60);
    const total = b1[1] - b1[0] + 1 + (b2[1] - b2[0] + 1) + (b3[1] - b3[0] + 1);
    expect(b2[1]).toBeLessThan(b3[0]);
    expect(total).toBe(60);
  });

  it("refuses to call openBrowser without a local browser executable", async () => {
    vi.resetModules();
    vi.stubEnv("REMOTION_BROWSER_EXECUTABLE", "");
    try {
      const { renderThumbnails } = await import("../src/thumbnails");
      await temporary(async (dir) => {
        await expect(
          renderThumbnails(loadTokens("demo"), ["One", "Two", "Three"], dir),
        ).rejects.toThrow();
      });
      expect(mockOpenBrowser).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
