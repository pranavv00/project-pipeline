import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Script } from "@studio/core";
import { DiskStore } from "@studio/storage";
import { phonemize } from "phonemizer";
import { temporary } from "../src/ffmpeg/run";
import { buildVoiceTrack, downloadKokoro, KokoroVoice } from "../src/voice";

const dtype = process.argv[2] ?? "q8";
if (dtype !== "q8" && dtype !== "fp16" && dtype !== "fp32" && dtype !== "q4" && dtype !== "q4f16")
  throw new Error("Expected q8, fp16, fp32, q4 or q4f16");
const line =
  "At first, the machine could do only one thing. It read a mark on a strip of paper, and moved a single step. But each mark changed what the machine would do next. Give it enough paper, and a few simple rules, and it could follow a calculation from beginning to end. The surprising part was that the rules themselves could also be written on the paper. Change the instructions, and the very same machine could sort a list of names, play a game of chess, or draw a map of the stars. The machine stayed the same. Only the marks on the paper had changed. And anyone who could write those marks could teach the machine a new task.";
await downloadKokoro({ dtype });
const voice = new KokoroVoice({ dtype, transcriber: null });
const start = performance.now();
await voice.load();
const loaded = performance.now();
const clip = await voice.synthesize(line, "af_heart", "en");
const elapsed = performance.now() - loaded;
const duration = (clip.audio.length - 44) / 48;
console.log(
  dtype,
  "load ms",
  Math.round(loaded - start),
  "audio ms",
  duration,
  "synthesis ms",
  Math.round(elapsed),
  "RTF",
  (elapsed / duration).toFixed(3),
  "peak RSS MiB",
  Math.round(process.resourceUsage().maxRSS / 1024),
);
assert.ok(duration > 28000, "Expected around 30 seconds of audio, including the end of the line");
if (dtype === "q8") {
  await assert.rejects(phonemize("नमस्ते दुनिया", "hi"), /Invalid language identifier: "hi"/);
  console.log('Hindi unavailable: the bundled phonemizer rejects "hi"');
  const dir = ".studio/proofs/voice";
  await mkdir(dir, { recursive: true });
  const sample = "Leibniz imagined a machine that could turn reasoning into arithmetic.";
  await temporary(async (folder) => {
    const store = new DiskStore(folder);
    const script = Script.parse({
      language: "en",
      styleSlug: "daily",
      workingTitle: "The machine",
      sources: [{ url: "https://example.org", title: "Sample", publisher: "Studio" }],
      lines: [sample, "The gears began to turn.", "One step followed another."].map((text, i) => ({
        text,
        id: "L" + (i + 1),
        beat: "story",
      })),
    });
    const options = { script, provider: voice, store, voiceId: "af_heart" };
    const original = await buildVoiceTrack(options);
    const changed = await buildVoiceTrack({
      ...options,
      pronunciation: { Leibniz: "/lˈaɪbnɪts/" },
    });
    assert.notEqual(original.audioKey, changed.audioKey);
    assert.equal(changed.lines[0]!.captions[0]!.text, "Leibniz");
    assert.equal(changed.lines[0]!.words[0]!.text, "Leibniz");
    console.log("IPA changed audio, retained Leibniz");
  });
  for (const id of ["af_heart", "bm_george"]) {
    const { audio } = await voice.synthesize(sample, id, "en");
    const path = join(dir, id + ".wav");
    await writeFile(path, audio);
    console.log(path);
  }
  if (process.env.WHISPER_MODEL) {
    const aligned = await new KokoroVoice().synthesize(
      "The quick brown fox jumps over the lazy dog.",
      "af_heart",
      "en",
    );
    console.log("Whisper", aligned.timing, aligned.words.length, "words");
    assert.equal(aligned.timing, "aligned");
  }
}
