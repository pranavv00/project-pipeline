import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stat } from "node:fs/promises";
import { expect, it } from "vitest";
import { RENDER_SIZES, TARGET_LUFS, VoiceTrack } from "@studio/core";
import { getLatestArtifact, getVideoPosition } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { measureLoudness, probe } from "../../media/src/index";
import { temporary } from "../../media/src/ffmpeg/run";
import { DiskStore } from "../../storage/src/index";
import { allowRehearsalScripts } from "../../agents/src/index";
import { createRuntime } from "../../workflows/src/runtime";
import { runProduction } from "../../workflows/src/production/local";

import { makeStage } from "../src/layout/safe-area";
import { loadTokens } from "../src/index";

// https://vitest.dev/api/test
it("produces both demo MP4s from an operator topic and checks their actual media streams", async () => {
  await temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const store = new DiskStore(join(dir, "objects"));
      const rt = await createRuntime({}, { db, store });
      // This test is about the media, not the words: the topic has no recorded script, so it
      // opts in to the rehearsal script that a real offline run refuses to use.
      allowRehearsalScripts(rt.agents);
      const result = await runProduction(rt, {
        brandSlug: "demo",
        topic: "Testing a new coding assistant",
        cacheDir: join(dir, "cache"),
        retry: { attempts: 1, backoffMs: 0 },
      });
      if (result.state === "needs_human") throw new Error(result.detail);
      expect((await getVideoPosition(db, result.videoId)).state).toBe("rendered");
      const track = VoiceTrack.parse(
        (await getLatestArtifact(db, result.videoId, "voice"))?.content,
      );
      expect(track.lines.every((line) => line.captions.length > 0)).toBe(true);
      expect(result.files.map((f) => f.aspect)).toEqual(["9:16", "16:9"]);
      for (const file of result.files) {
        const path = fileURLToPath(await store.signedUrl(file.storageKey));
        const info = await probe(path);
        expect(info).toMatchObject({
          ...RENDER_SIZES[file.aspect],
          container: "mp4",
          videoCodec: "h264",
          audioCodec: "aac",
          fps: 30,
        });
        // The demo's opening scene reserves this dark band exclusively for captions.
        // Decode the MP4 itself to catch a missing caption layer even with valid timings.
        // https://ffmpeg.org/ffmpeg-filters.html#crop
        // https://nodejs.org/api/child_process.html#child_processexecfilesyncfile-args-options
        const { w, h, x, y } = makeStage(file.aspect, loadTokens("demo").captions, {
          withCaptions: true,
        }).caption;
        const pixels = execFileSync("ffmpeg", [
          "-v",
          "error",
          "-ss",
          "0.6",
          "-i",
          path,
          "-vf",
          `crop=${w}:${h}:${x}:${y}`,
          "-frames:v",
          "1",
          "-pix_fmt",
          "gray",
          "-f",
          "rawvideo",
          "-",
        ]);
        expect(pixels.filter((value) => value > 210).length).toBeGreaterThan(500);
        expect(info.sizeBytes).toBe((await stat(path)).size);
        expect(info.sizeBytes).toBeGreaterThan(100000);
        expect(Math.abs(info.durationMs - track.durationMs)).toBeLessThan(150);
        expect(Math.abs((await measureLoudness(path)) - TARGET_LUFS)).toBeLessThan(1);
      }
    } finally {
      await db.close();
    }
  });
});
