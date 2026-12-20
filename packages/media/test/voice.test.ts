import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { afterEach, expect, it, vi } from "vitest";
import { Script, VoiceTrack } from "@studio/core";
import { DiskStore } from "@studio/storage";
import { buildVoiceTrack, ElevenLabsVoice, FakeVoice, probe } from "../src";
import { ffmpeg, temporary } from "../src/ffmpeg/run";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("deterministically generates timed WAV audio", () =>
  temporary(async (dir) => {
    const voice = new FakeVoice();
    const clip = await voice.synthesize("These are original words", "demo", "en");
    const again = await voice.synthesize("These are original words", "demo", "en");
    expect(clip.audio.equals(again.audio)).toBe(true);
    expect(clip.words).toEqual(again.words);
    const file = join(dir, "clip.wav");
    await writeFile(file, clip.audio);
    const info = await probe(file);
    expect(clip.words).toHaveLength(4);
    let end = 0;
    for (const word of clip.words) {
      expect(word.startMs).toBeGreaterThanOrEqual(end);
      expect(word.endMs).toBeGreaterThan(word.startMs);
      expect(word.endMs).toBeLessThanOrEqual(info.durationMs);
      end = word.endMs;
    }
  }));

it("retimes captions from cached speech and only voices the revised line", () =>
  temporary(async (dir) => {
    const store = new DiskStore(dir);
    const provider = new FakeVoice();
    const calls = vi.spyOn(provider, "synthesize");
    const script = Script.parse({
      language: "en",
      styleSlug: "daily",
      workingTitle: "Launch",
      sources: [{ url: "https://example.org", title: "News", publisher: "Demo" }],
      lines: ["Today", "₹1,000 crore", "One more thing"].map((text, i) => ({
        text,
        id: "L" + (i + 1),
        beat: "story",
      })),
    });
    const options = { script, store, provider, voiceId: "demo" };
    await buildVoiceTrack(options);
    script.lines[0]!.text = "More news today";
    const track = VoiceTrack.parse(await buildVoiceTrack(options));
    expect(calls).toHaveBeenCalledTimes(4);
    expect(calls.mock.calls[3]![0]).toBe("More news today");
    const [first, line, last] = track.lines;
    expect(first!.endMs).toBeLessThan(line!.startMs);
    expect(line!.endMs).toBeLessThan(last!.startMs);
    expect(line!.words).toHaveLength(4);
    expect(line!.captions).toEqual([
      {
        text: "₹1,000 crore",
        highlight: true,
        startMs: line!.words[0]!.startMs,
        endMs: line!.words[3]!.endMs,
      },
    ]);
    const path = join(dir, "track.wav");
    await store.getToFile(track.audioKey, path);
    expect((await probe(path)).durationMs).toBe(track.durationMs);
    script.lines[1]!.text = "₹1000 crore";
    const refreshed = await buildVoiceTrack(options);
    expect(refreshed.lines[1]!.captions[0]!.text).toBe("₹1000 crore");
    expect(calls).toHaveBeenCalledTimes(4);
  }));

it("requires both an explicit live selection and a key before fetch", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const voice = new ElevenLabsVoice();
  vi.stubEnv("VOICE_PROVIDER", undefined);
  vi.stubEnv("ELEVENLABS_API_KEY", "placeholder");
  await expect(voice.synthesize("Hello", "test", "en")).rejects.toThrow("VOICE_PROVIDER");
  vi.stubEnv("VOICE_PROVIDER", "elevenlabs");
  vi.stubEnv("ELEVENLABS_API_KEY", undefined);
  await expect(voice.synthesize("Hello", "test", "en")).rejects.toThrow("ELEVENLABS_API_KEY");
  expect(request).not.toHaveBeenCalled();
});

it("decodes a simulated timestamp response and groups characters by word", () =>
  temporary(async (dir) => {
    const file = join(dir, "response.mp3");
    await ffmpeg(["-f", "lavfi", "-i", "sine=duration=1", file]);
    const response = {
      audio_base64: (await readFile(file)).toString("base64"),
      alignment: {
        characters: [..."A दो"],
        character_start_times_seconds: [0, 0.2, 0.3, 0.45],
        character_end_times_seconds: [0.2, 0.3, 0.45, 0.7],
      },
    };
    vi.stubEnv("VOICE_PROVIDER", "elevenlabs");
    vi.stubEnv("ELEVENLABS_API_KEY", "placeholder");
    const request = vi.fn().mockResolvedValue(Response.json(response));
    vi.stubGlobal("fetch", request);
    const clip = await new ElevenLabsVoice().synthesize("A दो", "demo", "hinglish");
    expect(request).toHaveBeenCalledWith(
      "https://api.elevenlabs.io/v1/text-to-speech/demo/with-timestamps",
      expect.objectContaining({ method: "POST" }),
    );
    expect(clip.audio.toString("ascii", 0, 4)).toBe("RIFF");
    expect(clip.words).toEqual([
      { text: "A", startMs: 0, endMs: 200 },
      { text: "दो", startMs: 300, endMs: 700 },
    ]);
  }));
