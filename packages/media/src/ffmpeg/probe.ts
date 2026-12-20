import { resolve } from "node:path";
import { run } from "./run";

interface Stream {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  bit_rate?: string;
  pix_fmt?: string;
  field_order?: string;
  sample_aspect_ratio?: string;
  side_data_list?: { rotation?: number }[];
}

/** Read actual stream metadata, distinguishing MOV and MP4 by major brand. */
export async function probe(file: string) {
  const { stdout } = await run("ffprobe", [
    "-loglevel",
    "error",
    "-show_format",
    "-show_streams",
    "-of",
    "json",
    resolve(file),
  ]);
  const { format, streams } = JSON.parse(stdout) as {
    format: {
      format_name: string;
      duration: string;
      size: string;
      tags?: { major_brand?: string };
    };
    streams: Stream[];
  };
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  const [frames, seconds] = video?.avg_frame_rate?.split("/").map(Number) ?? [];
  const brand = format.tags?.major_brand?.trim();
  let container = format.format_name.split(",")[0]!;
  if (container === "mov" && brand && brand !== "qt")
    container = /^(iso|mp4|avc|M4V)/i.test(brand) ? "mp4" : brand;
  const [w, h] = video?.sample_aspect_ratio?.split(":").map(Number) ?? [];
  const rotated = !!((video?.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180);
  const width = video?.width ?? 0;
  const height = video?.height ?? 0;
  const ratio = (width * (w && h ? w / h : 1)) / height;
  return {
    container,
    videoCodec: video?.codec_name,
    audioCodec: audio?.codec_name,
    durationMs: Math.round(Number(format.duration) * 1000),
    sizeBytes: Number(format.size),
    width,
    height,
    aspectRatio: rotated ? 1 / ratio : ratio,
    fps: frames && seconds ? frames / seconds : 0,
    sampleRate: Number(audio?.sample_rate),
    channels: audio?.channels ?? 0,
    videoBitrate: Number(video?.bit_rate),
    audioBitrate: Number(audio?.bit_rate),
    pixelFormat: video?.pix_fmt,
    fieldOrder: video?.field_order,
  };
}

export type MediaInfo = Awaited<ReturnType<typeof probe>>;
