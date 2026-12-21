// https://vitest.dev/api/test
import { join } from "node:path";
import { stat } from "node:fs/promises";
import { it, expect } from "vitest";
import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { ffmpeg, temporary } from "../../media/src/ffmpeg/run";
import { arrival } from "../../publisher/src/simulation";
import { createRuntime, runPublishing } from "../src/index";

it.each(["codec", "aspect", "duration", "size"])(
  "checks %s against platform limits before sending",
  async (fault) => {
    await temporary(async (dir) => {
      const db = await createTestDb();
      try {
        const clock = new ManualClock("2026-12-01T00:00:00Z");
        const rt = await createRuntime({}, { db, clock, store: new DiskStore(dir) });
        const [width, height] = fault === "aspect" ? [1320, 120] : [270, 480];
        await rt.store.put("cover.jpg", Buffer.from([255, 216, 255, 217]));
        const file = join(dir, "demo.mp4");
        // https://ffmpeg.org/ffmpeg-filters.html#color
        await ffmpeg([
          "-f",
          "lavfi",
          "-i",
          `color=size=${width}x${height}:rate=30`,
          "-f",
          "lavfi",
          "-i",
          "sine=sample_rate=48000",
          "-t",
          fault === "duration" ? "1" : "4",
          "-c:v",
          fault === "codec" ? "mpeg4" : "libx264",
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
        const id = await arrival(
          db,
          clock,
          (await stat(file)).size + (fault === "size" ? 1 : 0),
          1,
          0,
          { width, height },
        );
        const result = await runPublishing(rt, id, (at) => {
          clock.set(new Date(at));
          return Promise.resolve(true);
        });
        const { youtube, instagram } = rt.publisher.fake!;
        expect(instagram.calls).toEqual([]);
        expect(result.destinations.find((d) => d.platform === "instagram")?.reason).toBe(
          "preflight",
        );
        // A one-second Short is allowed on YouTube. Reels must last at least three seconds.
        if (fault === "duration") expect(youtube.posts).toHaveLength(1);
        else {
          expect(youtube.calls).toEqual([]);
          expect(result.destinations.find((d) => d.platform === "youtube")?.reason).toBe(
            "preflight",
          );
        }
      } finally {
        await db.close();
      }
    });
  },
);
