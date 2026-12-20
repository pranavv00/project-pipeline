import { inspectBoxes } from "./ffmpeg/boxes";
import { probe, type MediaInfo } from "./ffmpeg";

export type Destination = "youtube_long" | "youtube_shorts" | "instagram_reels";

interface Limits {
  maxBytes?: number;
  maxDurationMs?: number;
  verified?: boolean;
}

// https://support.google.com/youtube/answer/71673
const youtube = { maxBytes: 256_000_000_000, verifiedMs: 12 * 3600000, defaultMs: 15 * 60000 };
// https://support.google.com/youtube/answer/15424877
const shortsMs = 180000;
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media#reels-specs
const reels = {
  minMs: 3000,
  maxMs: 900000,
  maxBytes: 300_000_000,
  minFps: 23,
  maxFps: 60,
  maxWidth: 1920,
  minRatio: 0.01,
  maxRatio: 10,
  idealRatio: 9 / 16,
  maxRate: 48000,
  maxChannels: 2,
  maxBitrate: 25000000,
  audioBitrate: 128000,
};

function checkReels(info: MediaInfo, errors: string[], warnings: string[]) {
  const { videoCodec, audioCodec, container, fps, aspectRatio } = info;
  if (!["mov", "mp4"].includes(container)) errors.push("Reels require a MOV or MP4 container");
  if (videoCodec && !["h264", "hevc"].includes(videoCodec))
    errors.push("Reels video codec must be H.264 or HEVC");
  if (audioCodec && audioCodec !== "aac") errors.push("Reels audio codec must be AAC");
  if (info.sampleRate > reels.maxRate || info.channels > reels.maxChannels)
    errors.push("Reels require mono or stereo audio at up to 48 kHz");
  if (info.durationMs < reels.minMs) errors.push("Reels duration must be at least 3 seconds");
  if (fps < reels.minFps || fps > reels.maxFps) errors.push("Reels frame rate must be 23–60 fps");
  if (info.width > reels.maxWidth) errors.push("Reels resolution exceeds 1920 horizontal pixels");
  if (aspectRatio < reels.minRatio || aspectRatio > reels.maxRatio)
    errors.push("Reels aspect ratio must be within 0.01:1 to 10:1");
  else if (Math.abs(aspectRatio - reels.idealRatio) > 0.001)
    warnings.push("Use 9:16 aspect ratio for Reels to avoid cropping");
  if (info.videoBitrate > reels.maxBitrate) errors.push("Reels video bitrate exceeds 25 Mbps");
  if (info.audioBitrate && Math.abs(info.audioBitrate - reels.audioBitrate) > 5000)
    warnings.push("Reels target audio bitrate is 128 kbps");
  if (info.pixelFormat && !info.pixelFormat.includes("420"))
    errors.push("Reels require 4:2:0 chroma subsampling");
  if (info.fieldOrder && !["progressive", "unknown"].includes(info.fieldOrder))
    errors.push("Reels require progressive scan");
}

function checkYoutube(info: MediaInfo, short: boolean, errors: string[], warnings: string[]) {
  // Studio's delivery profile follows recommendations, not exclusive upload formats.
  // https://support.google.com/youtube/answer/1722171
  if (info.container !== "mp4") errors.push("Studio requires an MP4 container for YouTube");
  if (info.videoCodec && info.videoCodec !== "h264")
    errors.push("Studio requires H.264 video codec for YouTube");
  if (info.audioCodec && info.audioCodec !== "aac")
    errors.push("Studio requires AAC audio codec for YouTube");
  if (![24, 25, 30, 48, 50, 60].some((rate) => Math.abs(info.fps - rate) < 0.1))
    warnings.push("Uncommon YouTube frame rate of " + info.fps + " fps");
  // https://support.google.com/youtube/answer/15424877
  if (short && info.aspectRatio > 1)
    errors.push("Shorts require a square or vertical aspect ratio");
  if (!short && info.aspectRatio <= 1 && info.durationMs <= shortsMs)
    errors.push("This aspect ratio and duration would classify the video as a Short");
  // https://support.google.com/youtube/answer/6375112
  if (!short && Math.abs(info.aspectRatio - 16 / 9) > 0.01)
    warnings.push("Standard YouTube long-form aspect ratio is 16:9");
  const edge = Math.min(info.width, info.height);
  // https://support.google.com/youtube/answer/10059070
  if (short && edge > 1080) errors.push("Shorts resolution exceeds 1080p");
  // https://support.google.com/youtube/answer/6375112
  if (edge < 240 || edge > 4320)
    warnings.push("Resolution outside YouTube's listed 240p–4320p recommendations");
}

/** Inspect every delivery constraint. Account verification defaults to false and overrides only tighten limits. */
export async function preflight(file: string, destination: Destination, limits: Limits = {}) {
  const info = await probe(file);
  const errors: string[] = [];
  const warnings: string[] = [];
  const instagram = destination === "instagram_reels";
  const short = destination === "youtube_shorts";
  const longMs = limits.verified ? youtube.verifiedMs : youtube.defaultMs;
  const maxMs = Math.min(
    limits.maxDurationMs ?? Infinity,
    instagram ? reels.maxMs : short ? shortsMs : longMs,
  );
  const maxBytes = Math.min(
    limits.maxBytes ?? Infinity,
    instagram ? reels.maxBytes : youtube.maxBytes,
  );
  if (!info.videoCodec) errors.push("Missing video stream");
  if (!info.audioCodec) errors.push("Missing audio stream");
  if (!(info.width > 0 && info.height > 0)) errors.push("Missing video resolution");
  if (!(info.fps > 0)) errors.push("Missing frame rate");
  if (!(info.durationMs > 0)) errors.push("Missing duration");
  if (info.durationMs > maxMs) errors.push("Video duration exceeds " + maxMs / 1000 + " seconds");
  if (!(info.sizeBytes > 0)) errors.push("Missing file size");
  if (info.sizeBytes > maxBytes) errors.push("File size exceeds " + maxBytes + " bytes");
  if (instagram) checkReels(info, errors, warnings);
  else checkYoutube(info, short, errors, warnings);
  // https://support.google.com/youtube/answer/1722171 and Meta Reel Specifications above.
  if (["mov", "mp4"].includes(info.container)) {
    const boxes = await inspectBoxes(file, info.sizeBytes);
    const findings = instagram ? errors : warnings;
    if (!boxes.fastStart)
      findings.push("Enable fast start by moving the moov box ahead of media data");
    if (boxes.editList)
      findings.push("Remove MP4 edit lists to avoid audio or video timing changes");
  }
  return { ok: errors.length === 0, errors, warnings, info };
}
