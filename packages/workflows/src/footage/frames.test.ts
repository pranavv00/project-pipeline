import { stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Cutaway } from "@studio/core";
import { probe } from "@studio/media";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { counterProgressAtMs } from "@studio/render/reel";
import { beatFrameTimes, extractFrames } from "./frames";

describe("beatFrameTimes and extractFrames", () => {
  it("takes the first beat's frame after its stat counter settles", () => {
    const cutaways = [
      Cutaway.parse({ id: "C1", beat: "B1", graphic: "stat", startMs: 0, endMs: 1500, variant: 0 }),
    ];
    const frames = beatFrameTimes({ cutaways, cutDurationMs: 4000 }, [
      { sceneId: "B1", startMs: 0, endMs: 1000 },
      { sceneId: "B2", startMs: 1000, endMs: 4000 },
    ]);
    expect(frames).toEqual([
      { sceneId: "B1", atMs: 850 },
      { sceneId: "B2", atMs: 2500 },
    ]);
    expect(counterProgressAtMs(0, 1500, 850)).toBe(1);
  });

  it("leaves a frame alone when the counter has already settled", () => {
    const cutaways = [
      Cutaway.parse({ id: "C1", beat: "B1", graphic: "stat", startMs: 0, endMs: 1500, variant: 0 }),
    ];
    const frames = beatFrameTimes({ cutaways, cutDurationMs: 4000 }, [
      { sceneId: "B1", startMs: 0, endMs: 3000 },
    ]);
    expect(frames).toEqual([{ sceneId: "B1", atMs: 1500 }]);
  });

  it("never asks for a frame past the end", () => {
    const cutaways = [
      Cutaway.parse({
        id: "C1",
        beat: "B1",
        graphic: "stat",
        startMs: 3900,
        endMs: 5000,
        variant: 0,
      }),
    ];
    const frames = beatFrameTimes({ cutaways, cutDurationMs: 4000 }, [
      { sceneId: "B1", startMs: 3800, endMs: 4000 },
    ]);
    expect(frames).toEqual([{ sceneId: "B1", atMs: 3966 }]);
  });

  it("extracts one PNG per beat at full size", async () => {
    await temporary(async (dir) => {
      const video = join(dir, "clip.mp4");
      await ffmpeg([
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1080x1920:rate=30:duration=2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        video,
      ]);
      const frames = await extractFrames(
        video,
        [
          { sceneId: "B1", atMs: 500 },
          { sceneId: "B2", atMs: 1500 },
        ],
        dir,
        null,
      );
      expect(frames).toHaveLength(2);
      for (const frame of frames) {
        const info = await stat(frame.path);
        expect(info.size).toBeGreaterThan(0);
        const probed = await probe(frame.path);
        expect(probed.width).toBe(1080);
        expect(probed.height).toBe(1920);
      }
    });
  }, 60_000);
});
