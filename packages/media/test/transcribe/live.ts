// WHISPER_MODEL=... node --import tsx packages/media/test/transcribe/live.ts [local WAV]
// Without an argument, record the fixture sentence with macOS say.
import assert from "node:assert/strict";
import { join } from "node:path";
import { CutList, Language, Transcript } from "@studio/core";
import { run, temporary } from "../../src/ffmpeg/run";
import { WhisperCppTranscriber } from "../../src/transcribe";
import { fileDigest } from "../../src/transcribe/model";

const language = Language.parse(process.argv[3] ?? "en");

await temporary(async (directory) => {
  const cutFile = process.argv[2] ?? join(directory, "fox.aiff");
  if (!process.argv[2])
    await run("say", ["-o", cutFile, "The quick brown fox jumps over the lazy dog."]);
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    cutFile,
  ]);
  const duration = Math.round(Number(stdout) * 1000);
  const cutList = CutList.parse({
    schemaVersion: 1,
    sourceSha256: await fileDigest(cutFile),
    sourceDurationMs: duration,
    cutDurationMs: duration,
    settings: {
      silenceThresholdDb: -32,
      minSilenceMs: 450,
      padMs: 0,
      minKeepMs: 250,
      joinFadeMs: 0,
    },
    kept: [{ sourceStartMs: 0, sourceEndMs: duration, cutStartMs: 0 }],
    removed: [],
    verified: null,
  });
  const t = Transcript.parse(
    await new WhisperCppTranscriber(console.log).transcribe({ cutFile, cutList, language }),
  );
  if (!process.argv[2]) {
    assert.equal(
      t.words
        .map((w) => w.roman)
        .join(" ")
        .toLowerCase()
        .replace(/\.$/u, ""),
      "the quick brown fox jumps over the lazy dog",
    );
  }
  console.log(t.words.map((w) => w.roman).join(" "));
});
