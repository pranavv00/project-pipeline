import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MIN_WORD_CONFIDENCE,
  SLACK_MS,
  chooseMoments,
  moveShort,
  titleIn,
  type Language,
  type LookId,
  type Moment,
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
import { HeldEdit, quickEdit } from "../footage/quick";
import { WORDS_FOLDER, correctedWords, type Spellings } from "../footage/words";
import {
  FINISHED,
  choicesOf,
  edgesOf,
  filmOf,
  heardFile,
  nameOf,
  readJson,
  readShorts,
  recordOf,
  wordsOf,
  type Heard,
  type Made,
  type Only,
} from "./kept";

export { filmOf };

export interface ShortsRequest {
  /** How many to make at most. */
  count: number;
  /** The longest each may run. */
  lengthSec: number;
  language: Language;
  /** Left out, each short gets the look its own words ask for. */
  look?: LookId;
  /** Names to write right the first time. */
  spellings?: Spellings;
}

/** 0 listening, 1 choosing, 2 making the shorts. */
export type ShortsStep = 0 | 1 | 2;

/**
 * How much is heard at once. Whisper writes at most 220 tokens an answer and drops what comes after.
 * Devanagari takes several tokens a word, so 20 seconds of quick Hindi do not fit.
 */
const PART_MS: Record<Language, number> = { en: 21_000, hi: 10_000, hinglish: 10_000 };

export interface ShortsOptions extends FootageOptions {
  /** Hears the whole recording once. Defaults to whisper.cpp with the model at WHISPER_MODEL. */
  listener?: Listener;
}

/** A crash leaves the file whole or absent, never half written. */
async function writeJson(file: string, value: object) {
  await writeFile(file + ".next", JSON.stringify(value));
  await rename(file + ".next", file);
}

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
  const done = await readJson<Heard>(heardFile(folder, language));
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
  await writeJson(heardFile(folder, language), all);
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

/** What the plan check says when a look cannot show these words in the time they take. */
const UNFIT = /^The plan broke|^No plan can be built/;
/** Looks to try in turn when Studio picks and its first pick does not fit. The last draws words as they are said. */
const FITS_MORE: LookId[] = ["minimal", "kinetic"];

/** What one short is made with. `keep` is the look Studio picked for it before. */
type Choices = Pick<ShortsRequest, "language" | "look" | "spellings"> & {
  keep?: LookId;
  startMs: number;
};

/** The same edit as Your clip. A look that does not fit is replaced only when Studio picked it. */
async function edit(
  clip: string,
  work: string,
  film: string,
  { look, ...request }: Choices,
  options: FootageOptions,
) {
  const looks = look ? [look] : [undefined, ...FITS_MORE];
  for (const [i, look] of looks.entries()) {
    try {
      return await quickEdit(
        clip,
        work,
        film,
        { ...request, ...(look && { look }) },
        undefined,
        options,
      );
    } catch (error) {
      // The checks' own words say why, whatever the person is told.
      const held = error instanceof HeldEdit ? error.detail : "";
      if (!(error instanceof Error && UNFIT.test(held || error.message))) throw error;
      if (i === looks.length - 1)
        throw new Error(
          look && held.includes("caption_read_time")
            ? `You speak too fast here for the captions of the ${look} look. Try another look, or let Studio pick.`
            : error.message,
          { cause: error },
        );
      // Each look starts from an empty studio. What was heard stays, so no look listens again.
      for (const name of ["db", "objects", "chunks"])
        await rm(join(work, name), { recursive: true, force: true });
    }
  }
  throw new Error("No look was tried.");
}

/**
 * Cut one short out of the recording and edit it. Its record is written last and names its film, so
 * a crash before that leaves the short as it was. `before` is the short it replaces, whose words
 * are used again.
 */
async function make(
  file: string,
  folder: string,
  { id, sourceStartMs, sourceEndMs, lengthMs, title, score, reason }: Moment & { id: string },
  choices: Omit<Choices, "startMs">,
  options: FootageOptions,
  before?: Made,
): Promise<Made> {
  const work = join(folder, "work-" + id);
  try {
    await rm(work, { recursive: true, force: true });
    await mkdir(work);
    const words = before && wordsOf(folder, before);
    // Shorts from before Studio kept their words have none.
    if (words && existsSync(words)) await cp(words, work, { recursive: true });
    const clip = join(work, "clip.mp4"),
      film = join(work, "film.mp4");
    await extractMoment(file, { sourceStartMs, sourceEndMs }, clip);
    const {
      made,
      durationMs,
      sensitive,
      words: mark,
    } = await edit(clip, work, film, { ...choices, startMs: sourceStartMs }, options);
    const said = (await correctedWords(work, choices.language))?.words.filter(
      (w) => w.corrected || w.confidence >= MIN_WORD_CONFIDENCE,
    );
    const done: Made = {
      ...{ id, sourceStartMs, sourceEndMs, lengthMs, score, reason },
      title: titleIn(said ?? []) ?? title,
      ...{ state: "done", made, durationMs, sensitive, words: mark },
      ...(before && { take: (before.take ?? 0) + 1 }),
    };
    const kept = wordsOf(folder, done);
    await rm(kept, { recursive: true, force: true });
    await mkdir(kept);
    await rename(join(work, WORDS_FOLDER), join(kept, WORDS_FOLDER));
    await rename(film, filmOf(folder, done));
    await writeJson(recordOf(folder, id), done);
    return done;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Make one finished short again, with the words as they are corrected now and with other edges if
 * any are asked for. The film before it stays until the new one is finished, and no other short is
 * touched.
 */
export async function remakeShort(
  file: string,
  folder: string,
  { short: id, edges }: Only,
  options: FootageOptions & { spellings?: Spellings } = {},
): Promise<Short> {
  const short = (await readShorts(folder))?.shorts.find((s) => s.id === id);
  if (short?.state !== "done") throw new Error("That short is not on the list.");
  const near = edges && (await edgesOf(folder, short));
  const moved = edges ? near && moveShort(short, near, edges) : short;
  if (!moved)
    throw new Error("A short starts and ends on a whole sentence, 5 to 90 seconds apart.");
  const { spellings, ...rest } = options;
  const { language, look } = choicesOf(id);
  try {
    const done = await make(
      file,
      folder,
      moved,
      { language, spellings, ...(look ? { look } : { keep: short.made as LookId }) },
      { transcriber: new SentenceListener(), ...rest },
      short,
    );
    await rm(filmOf(folder, short), { force: true });
    await rm(wordsOf(folder, short), { recursive: true, force: true });
    return done;
  } catch (error) {
    throw new Error(explain(error), { cause: error });
  }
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
      // The record comes last: a short that was moved by hand stays where it was put.
      const made = await readJson<Partial<Moment> & Omit<Made, keyof Moment>>(recordOf(folder, id));
      return { ...moment, ...(made ?? { state: "waiting" }), id };
    }),
  );

  report.onStep?.(2);
  await changed();
  for (const [i, short] of now.shorts.entries()) {
    if (short.state === "done") continue;
    now.shorts[i] = { ...short, state: "working" };
    await changed();
    try {
      now.shorts[i] = await make(
        file,
        folder,
        short,
        { language, look, spellings: request.spellings },
        { transcriber: hearing, ...options },
      );
    } catch (error) {
      now.shorts[i] = { ...short, state: "failed", message: explain(error) };
    }
    await changed();
  }

  if (now.shorts.every((s) => s.state === "failed")) {
    const first = now.shorts[0] as Extract<Short, { state: "failed" }>;
    throw new Error("No short could be finished. The first one stopped here: " + first.message);
  }
  await writeJson(join(folder, FINISHED), now);
  // Films from earlier choices, which nothing shows any more. A run that made none keeps them all.
  const kept = new Set(now.shorts.flatMap((s) => [s.id + ".json", nameOf(s), nameOf(s) + ".mp4"]));
  for (const name of await readdir(folder))
    if (/^(work-)?short-/.test(name) && !kept.has(name))
      await rm(join(folder, name), { recursive: true, force: true });
  // The note goes first: without it, the sound is written again.
  await rm(join(folder, "voice.json"), { force: true });
  await rm(join(folder, "voice.wav"), { force: true });
  return now;
}
