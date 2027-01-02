// The words of one clip, kept beside its film so they can be corrected and the film made again
// without listening twice. The dashboard reads these files too, so nothing here loads a renderer.
import { createHash } from "node:crypto";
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
  /** Corrections made before it was cut elsewhere that fit no word heard now. */
  lost: z.array(z.object({ text: z.string(), sourceStartMs: z.number() })).optional(),
});
export type Heard = z.infer<typeof Heard>;

/** The folder inside a recording's folder that an edit made again must not clear. */
export const WORDS_FOLDER = "words";
/** Each language is heard apart, so trying another one never loses the corrections of the first. */
const heardFile = (folder: string, language: Language) =>
  join(folder, WORDS_FOLDER, language + ".json");
const fixedFile = (folder: string, language: Language) =>
  join(folder, WORDS_FOLDER, language + ".fixed.json");

/**
 * Text a caption and the database can carry: no control character, and no half of a character
 * that needs two code units. Read by code point, such a half is a lone surrogate, Cs.
 */
const fits = (text: string) => !/[\p{Cc}\p{Cs}]/u.test(text);

/** Said when a correction does not fit. */
export const UNFIT = "Write each word with letters and marks only, without control characters.";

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
  read(
    fixedFile(folder, language),
    z
      .array(z.string().nullable())
      .transform((texts) => texts.map((t) => (t && fits(t) ? t : null))),
  );

/** The words as they go on screen: what was heard, with the operator's corrections. */
export async function correctedWords(folder: string, language: Language) {
  const heard = await readHeard(folder, language);
  if (!heard) return null;
  const fixed = await readCorrections(folder, language);
  return fixed ? correctTranscript(heard.transcript, fixed) : heard.transcript;
}

/** The words as the captions show them, in short. A film made from others has another mark. */
export async function wordsMark(folder: string, language: Language) {
  const words = (await correctedWords(folder, language))?.words.map((w) =>
    w.corrected || w.confidence >= MIN_WORD_CONFIDENCE ? w.roman : null,
  );
  return words && createHash("sha256").update(JSON.stringify(words)).digest("hex").slice(0, 16);
}

/** How the words kept in a folder stand to the film made from them. */
export interface WordsState {
  /** Words were corrected and the film was not made again with them. */
  stale: boolean;
  /** Corrections that still fit no word near their place, and when that is in the film. */
  lost: { text: string; atMs: number }[];
}
/** `mark` came with the film. A film from before Studio kept one is taken to be right. */
export async function wordsState(
  folder: string,
  language: Language,
  mark?: string,
): Promise<WordsState> {
  const heard = await readHeard(folder, language);
  const words = (await correctedWords(folder, language))?.words ?? [];
  const key = (text: string) => bare(text).word.toLowerCase();
  const lost = (heard?.lost ?? []).flatMap(({ text, sourceStartMs: at }) => {
    const off = (w: { sourceStartMs: number }) => Math.abs(w.sourceStartMs - at);
    if (words.some((w) => off(w) < 1500 && key(w.roman) === key(text))) return [];
    const nearest = [...words].sort((a, b) => off(a) - off(b))[0];
    return [{ text: bare(text).word || text, atMs: nearest?.cutStartMs ?? 0 }];
  });
  const stale = mark !== undefined && mark !== (await wordsMark(folder, language));
  return { stale, lost };
}

/**
 * What the operator typed, by a word's place in the clip. Only changes travel, so a tab opened
 * earlier never puts back what another has fixed.
 */
export const Changes = z.record(
  z.string().regex(/^\d{1,6}$/),
  z.string().max(100).refine(fits, UNFIT),
);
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

/** A correction that found no word when the clip was cut elsewhere, and when it is said. */
type Lost = NonNullable<Heard["lost"]>[number];
interface Said {
  key: string;
  from: number;
  to: number;
  /** What the operator wrote for it. */
  text: string | null;
}

/** Half of the shorter word is said while the other one is. */
const together = (a: Said, b: Said) =>
  Math.min(a.to, b.to) - Math.max(a.from, b.from) >= Math.min(a.to - a.from, b.to - b.from) / 2;

/** Pair words heard twice, in order: those heard the same, at about the same time. */
function heardAlike(old: Said[], now: Said[]) {
  const same = (i: number, j: number) =>
    old[i]!.key === now[j]!.key && Math.abs(old[i]!.from - now[j]!.from) < 500;
  const most = Array.from({ length: old.length + 1 }, () =>
    new Array<number>(now.length + 1).fill(0),
  );
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = now.length - 1; j >= 0; j--)
      most[i]![j] = Math.max(
        most[i + 1]![j]!,
        most[i]![j + 1]!,
        same(i, j) ? 1 + most[i + 1]![j + 1]! : 0,
      );
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < old.length && j < now.length;)
    if (same(i, j) && most[i]![j] === 1 + most[i + 1]![j + 1]!) pairs.push([i++, j++]);
    else if (most[i + 1]![j]! >= most[i]![j + 1]!) i++;
    else j++;
  return pairs;
}

/**
 * The corrections of a clip that now starts or ends elsewhere in the same recording. A word heard
 * the same again takes its correction along. Words heard otherwise take theirs only when as many
 * were heard in their place, each at its own time, so a correction never lands on another word.
 */
function carry(before: Heard, fixed: (string | null)[], now: Heard) {
  const texts: (string | null)[] = now.transcript.words.map(() => null);
  if (before.startMs === undefined || now.startMs === undefined) return { texts, lost: [] };
  const shift = before.startMs - now.startMs;
  const end = now.kept.at(-1)?.sourceEndMs ?? 0;
  const read = ({ transcript }: Heard, shift: number, fixed: (string | null)[]): Said[] =>
    transcript.words.map((w, i) => ({
      key: bare(w.heard).word.toLowerCase(),
      from: w.sourceStartMs + shift,
      to: w.sourceEndMs + shift,
      text: fixed[i] ?? null,
    }));
  const still = (from: number, to = from) => (from + to) / 2 >= 0 && (from + to) / 2 < end;
  const old = read(before, shift, fixed).filter((w) => still(w.from, w.to));
  const said = read(now, 0, []);
  const placed = new Set<Said>();
  const place = (word: Said, at: number) => {
    placed.add(word);
    texts[at] = word.text;
  };
  let i = 0,
    j = 0;
  for (const [nextOld, nextNew] of [...heardAlike(old, said), [old.length, said.length] as const]) {
    const other = old.slice(i, nextOld);
    if (other.length) {
      const [from, to] = [other[0]!.from, other.at(-1)!.to];
      const there = said
        .slice(j, nextNew)
        .map((word, k) => ({ word, at: j + k }))
        .filter(({ word }) => (word.from + word.to) / 2 >= from && (word.from + word.to) / 2 < to);
      if (there.length === other.length && there.every(({ word }, k) => together(word, other[k]!)))
        there.forEach(({ at }, k) => place(other[k]!, at));
    }
    if (nextOld < old.length) place(old[nextOld]!, nextNew);
    i = nextOld + 1;
    j = nextNew + 1;
  }
  const lost: Lost[] = old.flatMap((w) =>
    w.text === null || placed.has(w) ? [] : [{ text: w.text, sourceStartMs: Math.max(0, w.from) }],
  );
  for (const { text, sourceStartMs } of before.lost ?? [])
    if (still(sourceStartMs + shift)) lost.push({ text, sourceStartMs: sourceStartMs + shift });
  return { texts, lost };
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
  if (before && words(before) === words(heard)) return write(heardFile(folder, language), heard);
  const fixed = await readCorrections(folder, language);
  const { texts, lost } = before ? carry(before, fixed ?? [], heard) : { texts: [], lost: [] };
  await write(heardFile(folder, language), { ...heard, ...(lost.length && { lost }) });
  const spelled = heard.transcript.words.map((w, i) => {
    if (texts[i]) return texts[i];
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
/** A word that does not fit is left out, so a list written before Studio refused such text heals. */
export const Spellings = z
  .record(z.string(), z.unknown())
  .transform((all) =>
    Object.fromEntries(
      Object.entries(all).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" && fits(entry[0]) && fits(entry[1]),
      ),
    ),
  );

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
