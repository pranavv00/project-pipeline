import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The revision of ggerganov/whisper.cpp that holds OpenAI Whisper large-v3-turbo, MIT, as GGML. */
export const MODEL_REVISION = "5359861c739e955e79d9a303bcbc70fb988958b1";
export const MODEL_SHA256 = "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69";
export const MODEL_NAME = "ggml-large-v3-turbo.bin";
export const MODEL_BYTES = 1_624_555_275;
export const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_REVISION}/${MODEL_NAME}`;

/** Stream a digest so a long cut or the model never needs to fit in a JS buffer. */
export async function fileDigest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Verify WHISPER_MODEL or ~/.cache/whisper.cpp/ggml-large-v3-turbo.bin without fetching it. */
export async function verifyModel(
  path = process.env.WHISPER_MODEL || join(homedir(), ".cache", "whisper.cpp", MODEL_NAME),
) {
  const fix = `Set WHISPER_MODEL to the local ${MODEL_NAME} from ggerganov/whisper.cpp (SHA-256 ${MODEL_SHA256}).`;
  let digest: string;
  try {
    digest = await fileDigest(path);
  } catch (cause) {
    throw new Error(`Missing or unreadable model at ${path}. ${fix}`, { cause });
  }
  if (digest !== MODEL_SHA256) throw new Error(`Whisper model SHA-256 mismatch at ${path}. ${fix}`);
  return path;
}
