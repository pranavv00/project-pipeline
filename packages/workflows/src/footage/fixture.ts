import { writeFile } from "node:fs/promises";
import { createOfflineRunner, type AgentRunner } from "@studio/agents";
import reviewerRecording from "@studio/agents/fixtures/reviewer.json";
import { ReviewAnswer, type Clock, type ReviewCheck, type VideoId } from "@studio/core";
import type { Db } from "@studio/db";
import { FakeTranscriber, type Recognition, type Transcriber } from "@studio/media";
import { ffmpeg } from "@studio/media/ffmpeg";
import type { ReelRenderer } from "@studio/render/driver";
import type { Runtime } from "../runtime";
import { fileSha256 } from "./activities";
import { startFootage } from "./local";
import type { EditSettings } from "./types";

/** 20 Hinglish words from k3's demo, measured to pass the plan check in editorial. */
export const DEMO_WORDS =
  "Kya aap jaante hain kitna paisa bacha hai? 40 lakh rupaye. Yahi sach hai, aur yahi sabse bada sawaal hai.";

/** An 8 s 1080×1920 test pattern with a 220 Hz tone on for 3 s and off for 1 s (~3.1 words/s for DEMO_WORDS). */
export async function makeClip(path: string, durationSec = 8): Promise<void> {
  await ffmpeg([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=1080x1920:rate=30:duration=${durationSec}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=220:sample_rate=48000:duration=${durationSec}`,
    "-af",
    "volume='if(lt(mod(t,4),3),0.5,0)':eval=frame",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-ac",
    "2",
    "-shortest",
    path,
  ]);
}

/** A transcriber that places the given words evenly over the cut's kept ranges, through the real FakeTranscriber. */
export function placedTranscriber(text: string, fixtureFile: string): Transcriber {
  return {
    async transcribe(req) {
      const words = text.trim().split(/\s+/).filter(Boolean);
      const ranges = req.cutList.kept;
      const recognitions: Recognition[] = [];
      const base = Math.floor(words.length / ranges.length);
      const extra = words.length % ranges.length;
      let cursor = 0;
      ranges.forEach((range, i) => {
        const count = base + (i < extra ? 1 : 0);
        if (count === 0) return;
        const length = range.sourceEndMs - range.sourceStartMs;
        const slice = words.slice(cursor, cursor + count);
        cursor += count;
        slice.forEach((heard, j) => {
          const cutStartMs = range.cutStartMs + Math.floor((j * length) / count);
          const cutEndMs =
            j === count - 1
              ? range.cutStartMs + length
              : range.cutStartMs + Math.floor(((j + 1) * length) / count);
          recognitions.push({ cutStartMs, cutEndMs, heard, confidence: 0.9 });
        });
      });
      const digest = await fileSha256(req.cutFile);
      await writeFile(fixtureFile, JSON.stringify({ [digest]: recognitions }));
      return new FakeTranscriber(fixtureFile).transcribe(req);
    },
  };
}

/** A video in approved with a stored source_clip, made the way intake makes it. */
export async function approvedClip(
  rt: Runtime,
  file: string,
  settings: Partial<EditSettings> = {},
): Promise<VideoId> {
  const result = await startFootage(rt, {
    brandSlug: "demo",
    file,
    own: true,
    language: settings.language,
    look: settings.look ?? undefined,
    lengthSec: settings.lengthMs ? Math.round(settings.lengthMs / 1000) : undefined,
  });
  if (!result.ok) throw new Error(result.refusal.detail);
  return result.videoId;
}

/** An offline agent runner scripted with recorded reviewer answers (passing unless a low check is named). */
export function scriptedReviewer(
  db: Db,
  clock: Clock,
  lows: readonly (ReviewCheck | undefined)[],
): AgentRunner {
  const reviewer = lows.map((low) => {
    const parsed = ReviewAnswer.parse(reviewerRecording);
    if (low) parsed.scores[low] = { score: 2, reason: "Repair " + low };
    return { output: parsed };
  });
  return createOfflineRunner({ db, clock, script: { reviewer } });
}

/** A ReelRenderer that writes moving test-pattern chunks of the right length and size, with no browser. */
export function patternRenderer(): ReelRenderer {
  return {
    async run(job) {
      if (job.kind !== "beat") return;
      const frames = job.frameRange[1] - job.frameRange[0] + 1;
      await ffmpeg([
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1080x1920:rate=30",
        "-frames:v",
        String(frames),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-an",
        job.output,
      ]);
    },
    kill() {},
  };
}
