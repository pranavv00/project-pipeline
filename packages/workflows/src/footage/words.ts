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
  /** Where the clip starts in the longer recording it was cut from, if it was. */
  startMs: z.number().optional(),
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
/** The operator's text for each word, in order, and null for one they never touched. */
export const readCorrections = (folder: string, language: Language) =>
  read(fixedFile(folder, language), z.array(z.string().nullable()));

/** The words as they go on screen: what was heard, with the operator's corrections. */
export async function correctedWords(folder: string, language: Language) {
  const heard = await readHeard(folder, language);
  if (!heard) return null;
  const fixed = await readCorrections(folder, language);
  return fixed ? correctTranscript(heard.transcript, fixed) : heard.transcript;
}

/**
 * What the operator typed, by a word's place in the clip. Only changes travel, so a tab opened
 * earlier never puts back what another has fixed.
 */
export const Changes = z.record(z.string().regex(/^\d{1,6}$/), z.string().max(100));
export type Changes = Record<number, string>;

/** Add changes to the corrections made so far. It throws, and keeps nothing, when one does not fit. */
export async function keepCorrections(folder: string, language: Language, changes: Changes) {
  const heard = await readHeard(folder, language);
  if (!heard) throw new Error("This clip has no saved words.");
  const before = await readCorrections(folder, language);
  const words = heard.transcript.words.map((_, i) => changes[i] ?? before?.[i] ?? null);
  correctTranscript(heard.transcript, words);
  await write(fixedFile(folder, language), words);
}

/**
 * The corrections of a clip that now starts or ends elsewhere in the same recording: those of each
 * word that is heard the same at the same moment.
 */
function carry(before: Heard, fixed: (string | null)[], now: Heard): (string | null)[] {
  if (before.startMs === undefined || now.startMs === undefined) return [];
  const shift = now.startMs - before.startMs;
  const key = (text: string) => bare(text).word.toLowerCase();
  return now.transcript.words.map((word) => {
    const off = (old: { sourceStartMs: number }) =>
      Math.abs(word.sourceStartMs + shift - old.sourceStartMs);
    const [same] = before.transcript.words
      .map((old, i) => ({ old, text: fixed[i] ?? null }))
      .filter(({ old }) => key(old.heard) === key(word.heard) && off(old) < 500)
      .sort((a, b) => off(a.old) - off(b.old));
    return same?.text ?? null;
  });
}

/**
 * Keep what was heard. Corrections stay when they were made to these same words, or to the same
 * part of a longer recording. The rest start from the spellings the operator asked Studio to
 * remember.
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
  const fixed = before && (await readCorrections(folder, language));
  const carried = fixed ? carry(before, fixed, heard) : [];
  const spelled = heard.transcript.words.map((w, i) => {
    if (carried[i]) return carried[i];
    const text = spell(w.roman, spellings);
    return text === w.roman ? null : text;
  });
  if (spelled.some((text) => text !== null)) await write(fixedFile(folder, language), spelled);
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
  changes: Changes,
  remember: number[],
) {
  const spellings = new Map(Object.entries(await readSpellings(file)));
  const before = JSON.stringify([...spellings]);
  // Only words changed now. An older clip may still show a name the old way, which decides nothing.
  const written = new Map(
    Object.entries(changes).flatMap(([i, text]) => {
      const word = heard.words[Number(i)];
      if (!word) return [];
      return [[Number(i), { from: bare(word.roman).word.toLowerCase(), to: bare(text).word }]];
    }),
  );
  for (const { from, to } of written.values())
    if (spellings.has(from) && spellings.get(from) !== to) spellings.delete(from);
  for (const i of remember) {
    const word = written.get(i);
    if (word?.from && word.to) spellings.set(word.from, word.to);
  }
  if (JSON.stringify([...spellings]) !== before) await write(file, Object.fromEntries(spellings));
}
