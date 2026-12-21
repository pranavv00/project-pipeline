import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileDigest } from "../transcribe/model";

/** The three open models the podcast editor listens and looks with. */
const MODELS = {
  // pyannote segmentation 3.0, MIT, exported for sherpa-onnx.
  segments: {
    name: "pyannote-segmentation-3.0.onnx",
    url: "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/main/model.onnx",
    sha256: "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079",
  },
  // 3D-Speaker CAM++, Apache-2.0.
  voices: {
    name: "3dspeaker-campplus-voxceleb-16k.onnx",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx",
    sha256: "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5",
  },
  // OpenCV Zoo YuNet, MIT.
  faces: {
    name: "yunet-2023mar.onnx",
    url: "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
    sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  },
} as const;
export type PodcastModels = Record<keyof typeof MODELS, string>;

/** Paths to the models, each checked against its digest and fetched once when missing. */
export async function podcastModels(
  folder = process.env.PODCAST_MODELS || join(homedir(), ".cache", "studio", "podcast"),
): Promise<PodcastModels> {
  const entries = Object.entries(MODELS).map(async ([key, { name, url, sha256 }]) => {
    const file = join(folder, name);
    if ((await fileDigest(file).catch(() => "")) === sha256) return [key, file];
    const part = `${file}.${process.pid}.part`;
    await mkdir(dirname(file), { recursive: true });
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      await writeFile(part, Buffer.from(await answer.arrayBuffer()));
      const got = await fileDigest(part);
      if (got !== sha256) throw new Error(`its SHA-256 is ${got}, not ${sha256}`);
      await rename(part, file);
    } catch (cause) {
      throw new Error(`Cannot fetch ${name} from ${url}. Put the file at ${file}.`, { cause });
    } finally {
      await rm(part, { force: true });
    }
    return [key, file];
  });
  return Object.fromEntries(await Promise.all(entries)) as PodcastModels;
}
