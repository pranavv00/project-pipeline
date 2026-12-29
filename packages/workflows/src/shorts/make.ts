import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  chooseMoments,
  type Language,
  type LookId,
  type Quiet,
  type Short,
  type ShortsProgress,
  type TranscriptWord,
} from "@studio/core";
import {
  REEL_SETTINGS,
  detectSilences,
  extractMoment,
  extractVoice,
  inspectRecording,
  partsOf,
  planCut,
  SentenceListener,
  type Listener,
  type SpokenWord,
} from "@studio/media";
import type { FootageOptions } from "../footage/activities";
import { quickEdit } from "../footage/quick";

export interface ShortsRequest {
  /** How many to make at most. */
  count: number;
  /** The longest each may run. */
  lengthSec: number;
  language: Language;
  /** Left out, each short gets the look its own words ask for. */
  look?: LookId;
}

/** 0 listening, 1 choosing, 2 making the shorts. */
export type ShortsStep = 0 | 1 | 2;

/** Room for the silence kept at both ends and the recogniser's error, so a short keeps its limit. */
const SLACK_MS = 600;

/**
 * How much is heard at once. Whisper writes at most 220 tokens an answer and drops what comes after.
 * Devanagari takes several tokens a word, so 20 seconds of quick Hindi do not fit.
 */
const PART_MS: Record<Language, number> = { en: 21_000, hi: 10_000, hinglish: 10_000 };

interface Heard {
  words: TranscriptWord[];
  /** Every silence long enough to cut in without clipping a word. */
  quiet: Quiet[];
}
export interface ShortsOptions extends FootageOptions {
  /** Hears the whole recording once. Defaults to whisper.cpp with the model at WHISPER_MODEL. */
  listener?: Listener;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}
/** A crash leaves the file whole or absent, never half written. */
async function writeJson(file: string, value: object) {
  await writeFile(file + ".next", JSON.stringify(value));
  await rename(file + ".next", file);
}

/** Films and working files of one short, named by everything that decides what it looks like. */
export const filmOf = (folder: string, id: string) => join(folder, id + ".mp4");

function explain(error: unknown) {
  if (error instanceof Error && "cmd" in error)
    return "Studio could not read or draw this part of the recording.";
  return (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 300);
}

/** Everything said in the recording. Each part is kept as soon as it is heard. */
async function listen(
  file: string,
  folder: string,
  durationMs: number,
  language: Language,
  listener: Listener,
  onHeard: (ms: number) => Promise<void>,
): Promise<Heard> {
  const dir = join(folder, "listen-" + language);
  await mkdir(dir, { recursive: true });
  const done = await readJson<Heard>(join(dir, "heard.json"));
  if (done) return done;

  const wav = join(folder, "voice.wav");
  // A voice file left by a crash may be cut short. Its silences are only written once it is whole.
  let quiet = await readJson<Quiet[]>(join(folder, "voice.json"));
  if (!quiet) {
    await extractVoice(file, durationMs, wav);
    const measured = await detectSilences(wav, { ...REEL_SETTINGS, minSilenceMs: 150 });
    if (!Array.isArray(measured))
      throw new Error("Studio hears no speech in this recording. Check its sound and try again.");
    quiet = measured;
    await writeJson(join(folder, "voice.json"), quiet);
  }

  const words: SpokenWord[] = [];
  for (const part of partsOf(durationMs, quiet, PART_MS[language])) {
    const saved = join(dir, part.sourceStartMs + ".json");
    let heard = await readJson<SpokenWord[]>(saved);
    if (!heard) {
      heard = await listener.hear(wav, part, language);
      await writeJson(saved, heard);
    }
    words.push(...heard);
    await onHeard(part.sourceEndMs);
  }
  const all = { words: onCutClock(words, durationMs, quiet), quiet };
  await writeJson(join(dir, "heard.json"), all);
  return all;
}

/** Give each word its time with the pauses cut the way the edit will cut them. */
function onCutClock(words: SpokenWord[], sourceDurationMs: number, silences: Quiet[]) {
  // The list is only a map here. Nothing is cut with it, so it names no file.
  const list = planCut({ sourceDurationMs, sourceSha256: "0".repeat(64), silences });
  const removed = "reason" in list ? [] : list.removed;
  let at = 0,
    gone = 0;
  const cut = (ms: number) => {
    while (removed[at] && removed[at]!.sourceEndMs <= ms) {
      gone += removed[at]!.sourceEndMs - removed[at]!.sourceStartMs;
      at++;
    }
    return ms - gone - Math.max(0, ms - (removed[at]?.sourceStartMs ?? Infinity));
  };
  return words.map(
    (word) =>
      ({
        ...word,
        language: "other",
        corrected: false,
        cutStartMs: cut(word.sourceStartMs),
        cutEndMs: cut(word.sourceEndMs),
      }) as TranscriptWord,
  );
}

/** The shorts of the last run that made any. They stand until another run does. */
const FINISHED = "finished.json";

/** What the plan check says when a look cannot show these words in the time they take. */
const UNFIT = /^The plan broke|^No plan can be built/;
/** Looks to try in turn when Studio picks and its first pick does not fit. The last draws words as they are said. */
const FITS_MORE: LookId[] = ["minimal", "kinetic"];

/** The same edit as Your clip. A look that does not fit is replaced only when Studio picked it. */
async function edit(
  clip: string,
  work: string,
  { language, look }: ShortsRequest,
  options: FootageOptions,
) {
  const looks = look ? [look] : [undefined, ...FITS_MORE];
  for (const [i, look] of looks.entries()) {
    const film = join(work, `film-${i}.mp4`);
    try {
      const folder = join(work, String(i));
      await mkdir(folder);
      return {
        film,
        ...(await quickEdit(
          clip,
          folder,
          film,
          { language, ...(look && { look }) },
          undefined,
          options,
        )),
      };
    } catch (error) {
      if (!(error instanceof Error && UNFIT.test(error.message))) throw error;
      if (i === looks.length - 1)
        throw new Error(
          look && error.message.includes("caption_read_time")
            ? `You speak too fast here for the captions of the ${look} look. Try another look, or let Studio pick.`
            : error.message,
          { cause: error },
        );
    }
  }
  throw new Error("No look was tried.");
}

/**
 * Turn one long recording into its best shorts. It listens to the whole recording once, chooses the
 * moments, cuts each out as its own clip and gives it the same edit as Your clip. Shorts are made
 * one at a time, best first; one that fails says why and the rest go on. Everything finished stays
 * in `folder`, so running it again with the same folder carries on from there.
 */
export async function makeShorts(
  file: string,
  folder: string,
  request: ShortsRequest,
  report: { onStep?: (step: ShortsStep) => void; onChange?: (now: ShortsProgress) => unknown } = {},
  options: ShortsOptions = {},
): Promise<ShortsProgress> {
  const { language, look } = request;
  const hearing = new SentenceListener();
  const about = await inspectRecording(file);
  if ("reason" in about) throw new Error(about.detail);
  await mkdir(folder, { recursive: true });
  const now: ShortsProgress = { recordingMs: about.durationMs, heardMs: 0, shorts: [] };
  const changed = async () => void (await report.onChange?.(now));

  report.onStep?.(0);
  await changed();
  const { words, quiet } = await listen(
    file,
    folder,
    about.durationMs,
    language,
    options.listener ?? hearing,
    (ms) => ((now.heardMs = ms), changed()),
  );
  now.heardMs = about.durationMs;

  report.onStep?.(1);
  if (!words.length)
    throw new Error(
      "Studio heard no usable words. Check the sound, and that the language you chose is the one spoken.",
    );
  const moments = chooseMoments(
    words,
    { count: request.count, targetMs: request.lengthSec * 1000 - SLACK_MS },
    quiet,
    about.durationMs,
  );
  if (!moments.length)
    throw new Error(
      `Nothing in this recording opens on a strong line and reaches a finished sentence within ${request.lengthSec} seconds. Try a longer length.`,
    );
  now.shorts = await Promise.all(
    moments.map(async (moment): Promise<Short> => {
      const id = ["short", moment.sourceStartMs, moment.sourceEndMs, language, look ?? "auto"].join(
        "-",
      );
      const made = await readJson<Extract<Short, { state: "done" }>>(join(folder, id + ".json"));
      return { ...(made ?? { state: "waiting" }), ...moment, id };
    }),
  );

  report.onStep?.(2);
  await changed();
  for (const [i, short] of now.shorts.entries()) {
    if (short.state === "done") continue;
    const { id } = short;
    const work = join(folder, "work-" + id);
    now.shorts[i] = { ...short, state: "working" };
    await changed();
    try {
      await rm(work, { recursive: true, force: true });
      await mkdir(work);
      const clip = join(work, "clip.mp4");
      await extractMoment(file, short, clip);
      const { film, made, durationMs, sensitive } = await edit(clip, work, request, {
        transcriber: hearing,
        ...options,
      });
      await rename(film, filmOf(folder, id));
      const done = { state: "done" as const, made, durationMs, sensitive };
      await writeJson(join(folder, id + ".json"), done);
      now.shorts[i] = { ...short, ...done };
    } catch (error) {
      now.shorts[i] = { ...short, state: "failed", message: explain(error) };
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    await changed();
  }

  if (now.shorts.every((s) => s.state === "failed")) {
    const first = now.shorts[0] as Extract<Short, { state: "failed" }>;
    throw new Error("No short could be finished. The first one stopped here: " + first.message);
  }
  await writeJson(join(folder, FINISHED), now);
  // Films from earlier choices, which nothing shows any more. A run that made none keeps them all.
  const kept = new Set(now.shorts.map((s) => s.id));
  for (const name of await readdir(folder))
    if (/^(work-)?short-/.test(name) && !kept.has(name.replace(/\.\w+$/, "")))
      await rm(join(folder, name), { recursive: true, force: true });
  // The note goes first: without it, the sound is written again.
  await rm(join(folder, "voice.json"), { force: true });
  await rm(join(folder, "voice.wav"), { force: true });
  return now;
}
