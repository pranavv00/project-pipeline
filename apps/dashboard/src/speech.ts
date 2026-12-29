import { accessSync, constants, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import {
  MODEL_BYTES,
  MODEL_NAME,
  ModelDownloadError,
  downloadModel,
  modelBytesHeld,
} from "@studio/workflows/speech-model";
import { root } from "./edits";

/** Where the download goes: Studio's own folder, unless the operator keeps models elsewhere. */
const target = () =>
  join(resolve(root(), process.env.STUDIO_MODEL_DIR || ".studio/models"), MODEL_NAME);
/** A copy cut short is not the model. The digest is checked once after a download and before each edit. */
const whole = (file: string) => statSync(file, { throwIfNoEntry: false })?.size === MODEL_BYTES;

/** The speech model: the operator's own choice, or where whisper.cpp or Studio keeps it. */
export function speechModel() {
  const chosen = process.env.WHISPER_MODEL;
  if (chosen && existsSync(chosen)) return chosen;
  return [join(homedir(), ".cache/whisper.cpp", MODEL_NAME), target()].find(whole);
}

export interface MissingTool {
  name: string;
  why: string;
  command: string;
}
const onPath = (program: string) =>
  (process.env.PATH ?? "").split(delimiter).some((folder) => {
    try {
      accessSync(join(folder, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

/** The programs an edit runs that are not on this computer, and how to install each. */
export function missingTools(): MissingTool[] {
  const mac = process.platform === "darwin";
  return [
    {
      name: "FFmpeg",
      why: "reads your clip and writes the finished reel",
      programs: ["ffmpeg", "ffprobe"],
      command: mac ? "brew install ffmpeg" : "sudo apt install ffmpeg",
    },
    {
      name: "whisper.cpp",
      why: "runs the speech model",
      programs: ["whisper-cli"],
      // https://formulae.brew.sh/formula/whisper-cpp has builds for macOS and Linux.
      command: "brew install whisper-cpp",
    },
  ]
    .filter(({ programs }) => !programs.every(onPath))
    .map(({ name, why, command }) => ({ name, why, command }));
}

export type ModelState =
  | { state: "ready" }
  /** Not running. `bytes` arrived earlier and are kept. */
  | { state: "missing"; bytes: number; problem?: string }
  | { state: "downloading" | "checking"; bytes: number };
export interface Setup {
  model: ModelState;
  tools: MissingTool[];
  modelBytes: number;
}

interface Running {
  state: "downloading" | "checking";
  bytes: number;
  stop: AbortController;
  over: Promise<void>;
}
// One download for this server, however many tabs watch it or modules load this file.
const shared = globalThis as typeof globalThis & {
  studioSpeech?: { running?: Running; problem?: string };
};
const download = (shared.studioSpeech ??= {});

/** What the clip editor still needs. It looks at sizes and names only, so any page can ask. */
export async function setup(): Promise<Setup> {
  const { running, problem } = download;
  const model: ModelState = running
    ? { state: running.state, bytes: running.bytes }
    : speechModel()
      ? { state: "ready" }
      : { state: "missing", bytes: await modelBytesHeld(target()), problem };
  return { model, tools: missingTools(), modelBytes: MODEL_BYTES };
}

/** Start the download, or carry one on. A second press while it runs changes nothing. */
export function startDownload() {
  if (download.running || speechModel()) return;
  download.problem = undefined;
  const running: Running = {
    state: "downloading",
    bytes: 0,
    stop: new AbortController(),
    over: Promise.resolve(),
  };
  download.running = running;
  running.over = downloadModel(target(), {
    signal: running.stop.signal,
    // The digest is pinned, so another address can only bring the same file.
    url: process.env.STUDIO_MODEL_URL || undefined,
    onBytes: (bytes) => (running.bytes = bytes),
    onCheck: () => (running.state = "checking"),
  })
    .catch((error: unknown) => {
      if (running.stop.signal.aborted) return;
      if (!(error instanceof ModelDownloadError)) console.error(error);
      download.problem =
        error instanceof ModelDownloadError
          ? error.message
          : "Studio could not save the speech model. Check that its folder can be written to.";
    })
    .finally(() => (download.running = undefined));
}

/** Stop the download. What has arrived is kept. */
export async function stopDownload() {
  download.running?.stop.abort();
  await download.running?.over;
}
