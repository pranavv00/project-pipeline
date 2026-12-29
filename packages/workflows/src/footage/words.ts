// The words of one clip, kept beside its film so they can be corrected and the film made again
// without listening twice. The dashboard reads these files too, so nothing here loads a renderer.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  CutList,
  MIN_WORD_CONFIDENCE,
  Transcript,
  captionSpelling,
  correctTranscript,
  cutToSource,
  type Language,
  type TranscriptGap,
} from "@studio/core";
import { z } from "zod";

/** What was heard in one language, never altered, and the recording and cut it belongs to. */
const Heard = z.object({
  sourceSha256: z.string(),
  kept: CutList.shape.kept,
  transcript: Transcript,
});
export type Heard = z.infer<typeof Heard>;

/** The folder inside a recording's folder that an edit made again must not clear. */
export const WORDS_FOLDER = "words";
/** Each language is heard apart, so trying another one never loses the corrections of the first. */
const heardFile = (folder: string, language: Language) =>
  join(folder, WORDS_FOLDER, language + ".json");
const fixedFile = (folder: string, language: Language) =>
  join(folder, WORDS_FOLDER, language + ".fixed.json");

async function read<T>(file: string, shape: z.ZodType<T>): Promise<T | null> {
  try {
    return shape.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    // Missing, or damaged and worth no more than missing: the clip is listened to again.
    return null;
  }
}
async function write(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file + ".next", JSON.stringify(value), { mode: 0o600 });
  await rename(file + ".next", file);
}

export const readHeard = (folder: string, language: Language) =>
  read(heardFile(folder, language), Heard);
/** The operator's text for every word, in order, as `studio edit --correct` takes it. */
export const readCorrections = (folder: string, language: Language) =>
  read(fixedFile(folder, language), z.array(z.string()));

/** The words as they go on screen: what was heard, with the operator's corrections. */
export async function correctedWords(folder: string, language: Language) {
  const heard = await readHeard(folder, language);
  if (!heard) return null;
  const fixed = await readCorrections(folder, language);
  return fixed ? correctTranscript(heard.transcript, fixed) : heard.transcript;
}

/** Keep the operator's text for every word. It throws, and keeps nothing, when a word is missing. */
export async function keepCorrections(folder: string, language: Language, words: string[]) {
  const heard = await readHeard(folder, language);
  if (!heard) throw new Error("This clip has no saved words.");
  correctTranscript(heard.transcript, words);
  await write(fixedFile(folder, language), words);
}

/**
 * Keep what was heard. Corrections stay only when they were made to these same words. Otherwise
 * they start from the spellings the operator asked Studio to remember.
 */
export async function keepHeard(
  folder: string,
  language: Language,
  heard: Heard,
  spellings: Spellings = {},
) {
  const words = ({ transcript }: Heard) => transcript.words.map((w) => w.heard).join(" ");
  const before = await readHeard(folder, language);
  await write(heardFile(folder, language), heard);
  if (before && words(before) === words(heard)) return;
  const spelled = heard.transcript.words.map((w) => spell(w.roman, spellings));
  if (spelled.some((text, i) => text !== heard.transcript.words[i]!.roman))
    await write(fixedFile(folder, language), spelled);
  else await rm(fixedFile(folder, language), { force: true });
}

/**
 * Listening leaves a word it doubts out of the captions and notes it as a gap. A name is often
 * that word, so give it back its place here. The coverage check leaves it out again until the
 * operator corrects it.
 */
export function withDoubtedWords(
  transcript: Transcript,
  cut: Pick<CutList, "kept" | "cutDurationMs">,
): Transcript {
  const doubted = (g: TranscriptGap) => g.why === "low_confidence" && !!g.detail;
  const back = transcript.gaps.filter(doubted).map((g) => {
    const sourceStartMs = cutToSource(cut, g.cutStartMs);
    const heard = g.detail!;
    return {
      heard,
      roman: captionSpelling(heard, transcript.language),
      language: /[\u0900-\u097f]/u.test(heard)
        ? ("hi" as const)
        : /[A-Za-z]/.test(heard)
          ? ("en" as const)
          : ("other" as const),
      cutStartMs: g.cutStartMs,
      cutEndMs: g.cutEndMs,
      sourceStartMs,
      sourceEndMs: sourceStartMs + g.cutEndMs - g.cutStartMs,
      confidence: 0,
      corrected: false,
    };
  });
  return Transcript.parse({
    ...transcript,
    words: [...transcript.words, ...back].sort((a, b) => a.cutStartMs - b.cutStartMs),
    gaps: transcript.gaps.filter((g) => !doubted(g)),
  });
}

/**
 * Below this, a word that is shown is worth a second look. In one spoken test clip the four names
 * heard wrong scored 0.63 to 0.81, and this marks them with 6 of the 44 words heard right.
 */
const SURE = 0.82;

export interface EditableWord {
  /** Its place in the whole clip. */
  i: number;
  /** The word without the marks around it, which stay as they are when it is corrected. */
  text: string;
  before: string;
  after: string;
  /** As it was first heard, in Roman letters. */
  heard: string;
  /** "unsure" is worth checking. "left_out" was so unclear that the captions do not show it. */
  doubt: "unsure" | "left_out" | null;
}
export interface WordLine {
  /** When it is said, in the film. */
  atMs: number;
  words: EditableWord[];
}

/** The words as lines short enough to read, broken where a sentence or a breath ends. */
export function wordLines(heard: Transcript, shown: Transcript): WordLine[] {
  const lines: WordLine[] = [];
  let line: WordLine | undefined;
  shown.words.forEach((w, i) => {
    const before = shown.words[i - 1];
    if (
      !line ||
      !before ||
      /[.?!।]["'”)]*$/u.test(before.roman) ||
      w.cutStartMs - before.cutEndMs >= 700 ||
      line.words.length >= 12
    )
      lines.push((line = { atMs: w.cutStartMs, words: [] }));
    const doubt =
      w.corrected || w.confidence >= SURE
        ? null
        : w.confidence < MIN_WORD_CONFIDENCE
          ? "left_out"
          : "unsure";
    const { before: opening, word, after } = bare(w.roman);
    const first = bare(heard.words[i]!.roman).word;
    line.words.push({ i, text: word, before: opening, after, heard: first, doubt });
  });
  return lines;
}

/** Words the operator always writes one way, by how they are heard, without marks or capitals. */
export type Spellings = Record<string, string>;
export const Spellings = z.record(z.string(), z.string());

/** A word without the marks around it, and those marks. */
function bare(text: string) {
  const [, before = "", word = "", after = ""] =
    /^([“‘"'([]*)(.*?)([.,!?…:;।"'”’)\]]*)$/su.exec(text) ?? [];
  return { before, word, after };
}
function spell(text: string, spellings: Spellings) {
  const { before, word, after } = bare(text);
  const key = word.toLowerCase();
  return Object.hasOwn(spellings, key) ? before + spellings[key]! + after : text;
}

/** Kept beside the recordings, so it is for every later clip on this computer. */
export const SPELLINGS_FILE = "spellings.json";
export const readSpellings = async (file: string) => (await read(file, Spellings)) ?? {};

/**
 * Remember how some words are written, for later clips. Writing a remembered word another way
 * without asking to remember it forgets the old spelling.
 */
export async function learnSpellings(
  file: string,
  heard: Transcript,
  words: string[],
  remember: number[],
) {
  const spellings = new Map(Object.entries(await readSpellings(file)));
  const before = JSON.stringify([...spellings]);
  const written = heard.words.map((w, i) => ({
    from: bare(w.roman).word.toLowerCase(),
    to: bare(words[i]!).word,
  }));
  for (const { from, to } of written)
    if (spellings.has(from) && spellings.get(from) !== to) spellings.delete(from);
  for (const i of remember) {
    const word = written[i];
    if (word?.from && word.to) spellings.set(word.from, word.to);
  }
  if (JSON.stringify([...spellings]) !== before) await write(file, Object.fromEntries(spellings));
}
