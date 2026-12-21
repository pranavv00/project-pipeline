Implemented `@studio/media` and left the changes uncommitted for the lead.

**`pnpm check` passes.** All 200 tests across 22 files passed, including 29 new media tests. The media suite runs in about 1.2 seconds without network access.

## Files built

All paths below are relative to `packages/media/`.

| File | What it does |
|---|---|
| `package.json` | Workspace package, TypeScript source export and typecheck script. |
| `tsconfig.json` | Extends the repository's TypeScript configuration. |
| `src/index.ts` | Public exports for the package. |
| `src/speech/numbers.ts` | Indian number grouping, Hindi number words, currencies, percentages, decimals, years, ordinals, ranges, times and units. |
| `src/speech/index.ts` | Display-to-speech mapping, whole-word pronunciation overrides, highlights and caption timing. |
| `src/voice/audio.ts` | `VoiceProvider`, deterministic `FakeVoice`, macOS `SayVoice` and common WAV encoding. |
| `src/voice/elevenlabs.ts` | Explicitly gated live synthesis and character-to-word timestamp conversion. |
| `src/voice/index.ts` | `buildVoiceTrack`, line caching, audio assembly, caption offsets and ObjectStore persistence. |
| `src/music/index.ts` | `MusicProvider` and original FFmpeg oscillator music with an in-house licence. |
| `src/ffmpeg/run.ts` | Argument-array process execution, timeouts, temporary-file cleanup and installation errors. |
| `src/ffmpeg/probe.ts` | Container, stream, duration, dimensions, frame rate and bitrate inspection. |
| `src/ffmpeg/boxes.ts` | MP4 fast-start and edit-list inspection. |
| `src/ffmpeg/index.ts` | Two-pass loudness normalization, narration ducking, video concatenation and H.264/AAC muxing. |
| `src/preflight.ts` | Destination-specific validation with errors and warnings. |
| `test/speech.test.ts` | Multilingual number tables and pronunciation tests. |
| `test/voice.test.ts` | Determinism, timing, caching, captions, live gating and simulated ElevenLabs responses. |
| `test/ffmpeg.test.ts` | Real generated media, normalization, preflight failures, music, concatenation and muxing. |

The only change outside the package is the required nine-line workspace importer entry in `pnpm-lock.yaml`. Core, render and `PROGRESS.md` are untouched.

## Integration

The lead can assemble narration through the package's public exports.

```ts
import { buildVoiceTrack, FakeVoice } from "@studio/media";

const track = await buildVoiceTrack({
  script,
  store,
  provider: new FakeVoice(),
  voiceId: profile.voice.voiceId,
  pronunciation: profile.pronunciation,
});
```

`track.audioKey` identifies the stored WAV. `track.lines` carries absolute word and caption timings compatible with core's `timeScenes` and `RenderInput`.

The audio finishing sequence is `SynthMusic.generate`, `mixNarration`, `normalizeLoudness`, `muxAudio`, then `preflight`.

No core contract changes were needed.

## Official documentation checked

| Source | Findings |
|---|---|
| [ElevenLabs speech with timing](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps) | Confirmed the POST endpoint, API-key header, base64 audio, character alignment arrays, language option and multilingual model. |
| [YouTube upload limits](https://support.google.com/youtube/answer/71673?hl=en) | Default 15-minute limit. Verified accounts can upload up to 12 hours or 256 GB. |
| [YouTube Shorts classification](https://support.google.com/youtube/answer/15424877?hl=en) | Square or vertical videos up to three minutes qualify as Shorts. |
| [YouTube Shorts resolution](https://support.google.com/youtube/answer/10059070?hl=en) | Maximum Shorts resolution of 1080p. |
| [YouTube encoding settings](https://support.google.com/youtube/answer/1722171?hl=en) | MP4, H.264, AAC-LC, progressive scan, fast start and common frame rates. |
| [YouTube resolution and aspect ratio](https://support.google.com/youtube/answer/6375112?hl=en) | Standard 16:9 presentation and recommended resolutions from 240p through 4320p. |
| [Meta Instagram Reels publishing specifications](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) | MOV/MP4, H.264 or HEVC, AAC up to 48 kHz, 23–60 fps, maximum width 1920, recommended 9:16, 25 Mbps video maximum, 128 kbps audio, 3–900 seconds and 300 MB maximum. Confirmed front-loaded movie metadata and no edit lists. |

FFmpeg options were checked against the installed **9.1** command help, including filter, MP4 muxer and ffprobe options.

## Decisions and remaining verification

- Hinglish uses English quantity words with lakh and crore. Hindi uses Devanagari number words.
- Lines use a 140 ms gap. Cache keys include provider, voice ID, language and spoken text. Display-only changes reuse existing audio.
- YouTube preflight assumes an unverified account unless `verified: true` is supplied. Its MP4/H.264/AAC checks enforce Studio's delivery profile.
- I could not confirm exclusive YouTube frame-rate limits, a universal minimum resolution or a mandatory long-form aspect ratio. Those recommendations produce warnings.
- Meta closed-GOP structure and instantaneous peak bitrate are not independently verified. Preflight checks the reported stream bitrate.
- **SayVoice remains unverified on real speech.** macOS `say` reported a sandbox permission failure and produced empty audio during the smoke test. The provider rejects empty output and estimates timestamps from measured duration.
- ElevenLabs was tested with a simulated response and both refusal conditions. No paid request or real upload occurred.
- End-to-end Remotion integration remains with the lead, as assigned.