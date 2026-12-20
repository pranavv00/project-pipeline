import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  measureLoudness,
  normalizeLoudness,
  preflight,
  prepareSpeech,
  timeCaptions,
} from "../src/index";
import { ffmpeg, temporary } from "../src/ffmpeg/run";

async function makeClip(
  path: string,
  {
    size = "270x480",
    vcodec = "libx264",
    acodec = "aac",
    duration = 3,
    rate = 30,
    pixFmt = "yuv420p",
    sampleRate = 48000,
    channels = 1,
    faststart = true,
  } = {},
) {
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `color=size=${size}:duration=${duration}:rate=${rate}`,
    "-f",
    "lavfi",
    "-i",
    `sine=duration=${duration}:sample_rate=${sampleRate}`,
    "-c:v",
    vcodec,
    "-pix_fmt",
    pixFmt,
    "-c:a",
    acodec,
    "-ac",
    String(channels),
    ...(path.endsWith(".mp4") && faststart ? ["-movflags", "+faststart", "-use_editlist", "0"] : []),
    path,
  ]);
}

describe("prepareSpeech edge cases", () => {
  it("handles Indian grouping with decimals, Devanagari digits, negative amounts, and currency ranges", () => {
    expect(prepareSpeech("1,50,000.75", "en").spokenText).toBe(
      "one lakh fifty thousand point seven five",
    );
    expect(prepareSpeech("₹1,23,456.05", "en").spokenText).toBe(
      "one lakh twenty three thousand four hundred fifty six point zero five rupees",
    );
    expect(prepareSpeech("−₹5", "en").spokenText).toBe("minus five rupees");
    expect(prepareSpeech("-12.5%", "en").spokenText).toBe("minus twelve point five percent");
    expect(prepareSpeech("१,५०,०००", "hi").spokenText).toBe("एक लाख पचास हज़ार");
    expect(prepareSpeech("₹२.५ करोड़", "hi").spokenText).toBe("दो दशमलव पाँच करोड़ रुपये");
    expect(prepareSpeech("₹500–₹1,000", "en").spokenText).toBe(
      "five hundred to one thousand rupees",
    );
    expect(prepareSpeech("₹5–10 lakh", "en").spokenText).toBe("five to ten lakh rupees");
  });

  it("BUG: version numbers like 5.2.1 are misread as decimal + stray dot-digit", () => {
    // Expected: "5.2.1" should be spoken as "five point two point one", not "five point two .one".
    expect(prepareSpeech("5.2.1", "en").spokenText).toBe("five point two point one");
  });

  it("BUG: ISO dates like 2026-12-21 are misread as a range followed by a negative number", () => {
    // Expected: "2026-12-21" should not say "to twelve minus twenty one".
    const spoken = prepareSpeech("2026-12-21", "en").spokenText;
    expect(spoken).not.toContain("minus");
    expect(spoken).not.toContain(" to ");
  });

  it("BUG: '₹1.5 lakh crore' places 'rupees' between 'lakh' and 'crore'", () => {
    // Expected: "one point five lakh crore rupees", not "one point five lakh rupees crore".
    expect(prepareSpeech("₹1.5 lakh crore", "en").spokenText).toBe(
      "one point five lakh crore rupees",
    );
  });

  it("BUG: Indian phone number '9876543210' is read as 987 crore instead of digits", () => {
    // Expected: a 10-digit phone number should not be read with crore/lakh scales.
    const spoken = prepareSpeech("Call 9876543210", "en").spokenText;
    expect(spoken).not.toContain("crore");
  });

  it("BUG: mixed currency range '$5-₹10' drops the rupee unit", () => {
    // Expected: "$5-₹10" should retain both currencies ("five dollars to ten rupees").
    const spoken = prepareSpeech("$5-₹10", "en").spokenText;
    expect(spoken).toContain("dollar");
    expect(spoken).toContain("rupee");
  });

  it("BUG: '₹1.0' uses singular 'rupee' and '1,000st' passes NaN to ordinal", () => {
    // Expected: "₹1.0" is a decimal amount; "1,000st" should not return "NaN" or break.
    expect(prepareSpeech("₹1.0", "en").spokenText).toBe("one point zero rupees");
    expect(prepareSpeech("1,000st", "hi").spokenText).not.toContain("undefined");
    expect(prepareSpeech("1,000st", "en").spokenText).toBe("one thousandth");
  });

  it("BUG: 'Rs 500' works only with Rs. or Rs — verify 'Rs 500' and pronunciation key with punctuation", () => {
    expect(prepareSpeech("Rs 500", "en").spokenText).toBe("five hundred rupees");
    // Pronunciation dictionary entry with non-word punctuation (e.g. "Next.js") is never matched as one token.
    const res = prepareSpeech("Next.js is fast", "en", { "Next.js": "next jay ess" });
    expect(res.spokenText).toBe("next jay ess is fast");
  });

  it("BUG: prepareSpeech rejects huge integers (> MAX_SAFE_INTEGER) by throwing instead of speaking digits", () => {
    // Expected: a 17-digit number (e.g. account/ID/hash) should be voiced safely, not crash buildVoiceTrack.
    expect(() => prepareSpeech("123456789012345678", "en")).not.toThrow();
  });

  it("timeCaptions aligns multi-word expanded numbers and throws on missing timings", () => {
    const { tokens } = prepareSpeech("Budget ₹1,50,000 crore today", "en");
    const flat = tokens.flatMap((t) => t.words);
    const words = flat.map((text, i) => ({ text, startMs: i * 100, endMs: (i + 1) * 100 }));
    const captions = timeCaptions(tokens, words);
    expect(captions.map((c) => c.highlight)).toEqual([false, true, false]);
    expect(captions[1]).toMatchObject({ text: "₹1,50,000 crore", startMs: 100 });
    expect(() => timeCaptions(tokens, words.slice(0, 2))).toThrow(/missing word timings/i);
  });
});

describe("preflight per platform and loudness", () => {
  it("catches wrong video codec, audio codec, chroma subsampling, and fps on Reels", () =>
    temporary(async (dir) => {
      const badVideo = join(dir, "badv.mp4");
      await makeClip(badVideo, { vcodec: "mpeg4" });
      expect((await preflight(badVideo, "instagram_reels")).errors.join()).toMatch(/video codec/i);

      const badAudio = join(dir, "bada.mp4");
      await makeClip(badAudio, { acodec: "libmp3lame" });
      expect((await preflight(badAudio, "instagram_reels")).errors.join()).toMatch(/audio codec/i);

      const badChroma = join(dir, "badc.mp4");
      await makeClip(badChroma, { pixFmt: "yuv444p" });
      expect((await preflight(badChroma, "instagram_reels")).errors.join()).toMatch(/4:2:0/i);

      const fps23 = join(dir, "fps23.mp4");
      await makeClip(fps23, { rate: 23 });
      expect((await preflight(fps23, "instagram_reels")).ok).toBe(true);

      const fps61 = join(dir, "fps61.mp4");
      await makeClip(fps61, { rate: 61 });
      expect((await preflight(fps61, "instagram_reels")).errors.join()).toMatch(/frame rate/i);
    }));

  it("checks exact aspect-ratio boundary for YouTube Shorts (1:1 allowed, >1 rejected) and audio codec for YouTube", () =>
    temporary(async (dir) => {
      const square = join(dir, "sq.mp4");
      await makeClip(square, { size: "360x360" });
      expect((await preflight(square, "youtube_shorts")).ok).toBe(true);

      const badAudio = join(dir, "yt-mp3.mp4");
      await makeClip(badAudio, { size: "640x360", acodec: "libmp3lame" });
      expect((await preflight(badAudio, "youtube_long")).errors.join()).toMatch(/audio codec/i);

      const mov = join(dir, "yt.mov");
      await makeClip(mov, { size: "270x480" });
      expect((await preflight(mov, "youtube_shorts")).errors.join()).toMatch(/mp4/i);
      expect((await preflight(mov, "instagram_reels")).errors.join()).not.toMatch(/container/i);
    }));

  it("enforces exact maxDurationMs boundary (equal passes, +1 fails)", () =>
    temporary(async (dir) => {
      const file = join(dir, "exact.mp4");
      await makeClip(file, { size: "270x480", duration: 3 });
      const info = (await preflight(file, "instagram_reels")).info;
      expect((await preflight(file, "instagram_reels", { maxDurationMs: info.durationMs })).ok).toBe(
        true,
      );
      expect(
        (await preflight(file, "instagram_reels", { maxDurationMs: info.durationMs - 1 })).errors.join(),
      ).toMatch(/duration/i);
    }));

  it("normalizes pink noise and stereo tones within 1 LU of -14 LUFS and rejects silence", () =>
    temporary(async (dir) => {
      const noise = join(dir, "noise.wav");
      const out = join(dir, "out.wav");
      await ffmpeg([
        "-f",
        "lavfi",
        "-i",
        "anoisesrc=color=pink:duration=3:amplitude=0.05",
        "-ac",
        "2",
        noise,
      ]);
      await normalizeLoudness(noise, out);
      expect(Math.abs((await measureLoudness(out)) + 14)).toBeLessThan(1);

      const silence = join(dir, "silence.wav");
      await ffmpeg(["-f", "lavfi", "-i", "anullsrc=duration=2", silence]);
      await expect(normalizeLoudness(silence, join(dir, "s-out.wav"))).rejects.toThrow();
    }));
});
