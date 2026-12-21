import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Script, type Language } from "@studio/core";
import { DiskStore } from "@studio/storage";
import { expect, it, vi } from "vitest";
import { temporary } from "../src/ffmpeg/run";
import { prepareSpeech } from "../src/speech";
import { assembleTranscript } from "../src/transcribe/transcript";
import { buildVoiceTrack, FakeVoice, KokoroVoice, KOKORO_VOICES } from "../src/voice";
import { timeVoice, alignWords } from "../src/voice/align";

const script = Script.parse({
  language: "en",
  styleSlug: "daily",
  workingTitle: "Machines",
  sources: [{ url: "https://example.org", title: "Example", publisher: "Studio" }],
  lines: ["Leibniz made gears.", "A lock clicks.", "A wheel turns."].map((text, i) => ({
    text,
    id: "L" + (i + 1),
    beat: "story",
  })),
});

it.each(["model", "aligned", "estimated"])(
  "validates three %s lines, including cache hits",
  (kind) =>
    temporary(async (dir) => {
      const synthesize = vi.fn(async (text: string, id: string, language: Language) => {
        const clip = await new FakeVoice().synthesize(text, id, language);
        if (kind === "model") return clip;
        return timeVoice(clip.audio, text, language, {
          transcribe(input) {
            if (kind === "estimated") return Promise.reject(new Error("Whisper not installed"));
            return Promise.resolve(
              assembleTranscript(
                input,
                { name: "fake", model: "fixture", modelSha256: null },
                clip.words.map((w) => ({
                  heard: w.text,
                  confidence: 1,
                  cutStartMs: w.startMs,
                  cutEndMs: w.endMs,
                })),
              ),
            );
          },
        });
      });
      const options = {
        script,
        store: new DiskStore(dir),
        provider: { name: "fixture", synthesize },
        voiceId: "test",
        pronunciation: { Leibniz: "LYBE nits /lˈaɪbnɪts/" },
      };
      const track = await buildVoiceTrack(options);
      expect(await buildVoiceTrack(options)).toEqual(track);
      expect(synthesize).toHaveBeenCalledTimes(3);
      expect(synthesize.mock.calls[0]![0]).toBe("LYBE nits made gears.");
      expect(track.lines[0]!.words[0]!.text).toBe("Leibniz");
      expect(track.lines[0]!.captions[0]!.text).toBe("Leibniz");
      expect(track.timing).toBe(kind);
      expect(track.lineTimings).toEqual({ L1: kind, L2: kind, L3: kind });
      let previous = 0;
      for (const word of track.lines.flatMap((l) => l.words)) {
        expect(word.startMs).toBeGreaterThanOrEqual(previous);
        expect(word.endMs).toBeGreaterThan(word.startMs);
        previous = word.endMs;
      }
    }),
);

it("matches repetitions around substitutions and rejects unrelated audio", () => {
  const heard = ["One", "two", "three", "one"].map((heard, i) => ({
    heard,
    confidence: 1,
    cutStartMs: i * 300,
    cutEndMs: i * 300 + 200,
  }));
  const words = alignWords("one quiet three one.", heard, 1200);
  expect(words?.[1]).toEqual({ text: "quiet", startMs: 200, endMs: 600 });
  expect(words?.[3]).toEqual({ text: "one.", startMs: 900, endMs: 1100 });
  expect(alignWords("completely different", heard, 1200)).toBeUndefined();
});

it("keeps IPA out of other providers and preserves surrounding punctuation", () => {
  const book = { Leibniz: "/lˈaɪbnɪts/" };
  expect(prepareSpeech("Leibniz!", "en", book, true).spokenText).toBe("[Leibniz](/lˈaɪbnɪts/)!");
  expect(prepareSpeech("Leibniz!", "en", book).spokenText).toBe("Leibniz!");
});

it("explains the download step and refuses corrupted cache files before loading", () =>
  temporary(async (cache) => {
    const voice = new KokoroVoice({ cache });
    await expect(voice.load()).rejects.toThrow(cache);
    await expect(voice.load()).rejects.toThrow("pnpm test:voice");
    await writeFile(join(cache, "config.json"), "bad");
    await expect(voice.load()).rejects.toThrow("SHA-256 mismatch");
  }));

it("rejects all four Hindi voices before inference", async () => {
  for (const id of KOKORO_VOICES.hi)
    await expect(new KokoroVoice().synthesize("नमस्ते", id, "hi")).rejects.toThrow(
      "phonemizer 1.2.1 rejects hi",
    );
});
