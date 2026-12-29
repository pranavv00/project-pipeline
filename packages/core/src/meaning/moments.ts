import type { Beat, HookCandidate, TranscriptWord } from "../footage";
import { words as tokens } from "../text";
import { analyseSpeech, stopWords } from "./analysis";
import { resolved } from "./hooks";

/** One stretch of a long recording that can stand on its own as a short. */
export interface Moment {
  /** Where to cut it out of the recording, with a little of the silence at both ends. */
  sourceStartMs: number;
  sourceEndMs: number;
  /** How long it runs once its pauses are cut. */
  lengthMs: number;
  /** The words it opens with. */
  title: string;
  /** Orders the moments of one recording. It says nothing about how many people will watch. */
  score: number;
  /** One sentence, made only of what was measured in the words. */
  reason: string;
}

/** A quiet stretch of the recording. */
export interface Quiet {
  sourceStartMs: number;
  sourceEndMs: number;
}

export interface MomentRequest {
  count: number;
  /** The longest a moment may run once its pauses are cut. */
  targetMs: number;
  /** The shortest worth making. */
  minMs?: number;
}

/** Shorter than this, a stretch is a remark and not yet a short. */
export const MIN_MOMENT_MS = 15_000;
/** What a person may ask for when they move an edge. The 90 seconds leave room for SLACK_MS. */
export const SHORT_MIN_MS = 5_000;
/** Room for the silence kept at both ends and the recogniser's error, so a short keeps its limit. */
export const SLACK_MS = 600;
export const SHORT_MAX_MS = 90_000 - SLACK_MS;
/** The weakest opening signal in scoreHooks, a one-line instruction, scores this. */
const STRONG = 0.8;
/** With the pauses cut, words this far apart mean speech nobody could make out, or music. */
const LOST_MS = 2000;
/** The shortest pause that can end a subject. */
const BREAK_MS = 800;

const isStop = ({ heard, roman }: TranscriptWord) =>
  /[.?!।]["'”)]?$/.test(heard) || /[.?!]["'”)]?$/.test(roman);

/**
 * Speech recognition leaves out full stops for whole stretches, and joins sentences with commas
 * across a long pause. There the pause itself ends the sentence.
 */
function closeSentences(words: readonly TranscriptWord[], pauses: number[]): TranscriptWord[] {
  let since = 0;
  return words.map((word, i) => {
    since++;
    const pause = pauses[i]!;
    const comma = /,$/.test(word.heard);
    const missing = pause >= 600 && since > 25;
    const joined = pause >= 900 && comma;
    // Once the stops are known to be missing, each further pause counts until one is written again.
    if (isStop(word)) since = 0;
    else if (missing || joined) {
      if (joined) since = 0;
      // A danda, which ends a sentence without claiming the recogniser wrote a full stop there.
      return { ...word, heard: word.heard.replace(/,$/, "") + "।" };
    }
    return word;
  });
}

const contentOf = (words: TranscriptWord[]) =>
  new Set(
    tokens(words.map((w) => w.roman).join(" ")).filter((t) => t.length > 2 && !stopWords.has(t)),
  );

function shared(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const word of a) if (b.has(word)) n++;
  return n;
}

/** What is being said, in a form two tellings of the same thing share. */
function gist(words: TranscriptWord[]) {
  const said = tokens(words.map((w) => w.roman).join(" "));
  const runs = new Set<string>();
  for (let i = 0; i + 8 <= said.length; i++) runs.add(said.slice(i, i + 8).join(" "));
  return { content: contentOf(words), runs };
}
function sameThing(a: ReturnType<typeof gist>, b: ReturnType<typeof gist>) {
  const least = Math.min(a.content.size, b.content.size);
  return shared(a.runs, b.runs) > 0 || (least > 0 && shared(a.content, b.content) / least >= 0.6);
}

/** The opening sentence, cut at a word when it is too long for a heading. */
function titleOf(words: TranscriptWord[]) {
  let title = "";
  for (const { roman } of words) {
    if (title && title.length + roman.length > 64) return title.replace(/[,;:]$/, "") + "…";
    title += (title && " ") + roman;
  }
  return title.replace(/[.,;:]$/, "");
}

/** The title of a clip by its own words. */
export function titleIn(words: TranscriptWord[]) {
  const opening = analyseSpeech({ words }).beats[0]?.words;
  return opening && titleOf(words.slice(opening.first, opening.last + 1));
}

const OPENINGS: Record<string, string> = {
  "Direct question": "a direct question",
  "Contrast or before and after": "a contrast",
  "Concrete number in the first two seconds": "a number in its first two seconds",
  "Unexpected claim": "an unexpected claim",
  "One-line instruction": "a short instruction",
};

function reasonOf(hook: HookCandidate, breath: boolean) {
  const opens = Object.entries(OPENINGS)
    .filter(([signal]) => hook.reasons.includes(signal))
    .map(([, words]) => words);
  return (
    `It opens with ${opens.slice(0, 2).join(" and ")}, ` +
    (hook.scores.payoff >= 0.9 ? "the next lines follow it up, " : "") +
    `and it ends on a finished sentence${breath ? " with a pause after it" : ""}.`
  );
}

/**
 * Up to `count` stretches that do not overlap or repeat each other, best first. Each opens on a
 * sentence with a hook that needs nothing said before it, and ends on a resolved sentence. A
 * recording with fewer such stretches gives fewer moments. `cut` times in `heard` are on the clock
 * with the pauses cut, and `quiet` holds the recording's silences in order.
 */
export function chooseMoments(
  heard: readonly TranscriptWord[],
  { count, targetMs, minMs = MIN_MOMENT_MS }: MomentRequest,
  quiet: readonly Quiet[],
  recordingMs: number,
): Moment[] {
  if (!heard.length) return [];
  const pauses = pausesAfter(heard, quiet);
  const words = closeSentences(heard, pauses);
  const { beats, hookCandidates } = analyseSpeech({ words });
  const breath = breakLength(words, pauses);
  const after = beats.map((b) => pauses[b.words.last]!);
  const turns = beats.map((_, i) => turnsAt(words, beats, i, i > 0 && after[i - 1]! >= breath));

  const found: Stretch[] = [];
  beats.forEach((opening, i) => {
    const hook = hookCandidates[i]!;
    const { first, last: end } = opening.words;
    if (
      hook.scores.strength < STRONG ||
      hook.scores.standalone < 0.9 ||
      end - first < (opening.kinds.includes("question") ? 3 : 4) ||
      !(first === 0 || isStop(words[first - 1]!))
    )
      return;
    const start = words[first]!.cutStartMs;
    const fresh = i === 0 || after[i - 1]! >= breath;
    let changes = 0;
    for (let j = i; j < beats.length; j++) {
      const beat = beats[j]!;
      const { first: from, last } = beat.words;
      const length = words[last]!.cutEndMs - start;
      if (length > targetMs || lostBetween(words, Math.max(first, from - 1), last)) break;
      if (j > i) changes += turns[j] ? 0.2 : after[j - 1]! >= breath ? 0.1 : 0;
      if (length < minMs || !(isStop(words[last]!) || last === words.length - 1)) continue;
      const line = words
        .slice(from, last + 1)
        .map((w) => w.roman)
        .join(" ");
      if (!resolved(line, beat)) continue;
      const next = hookCandidates[j + 1];
      const paused = !next || after[j]! >= breath;
      const close = paused ? 1 : next.reasons.includes("Needs earlier context") ? 0 : 0.4;
      const fill = Math.min(1, length / Math.min(30_000, 0.6 * targetMs));
      const fillers = words
        .slice(first, last + 1)
        .filter((w) => /^(u+[mh]+|erm+|hm+)\W*$/i.test(w.roman));
      const score =
        0.5 * hook.total +
        (fresh ? 0.15 : 0) +
        0.2 * close +
        0.15 * fill -
        changes -
        Math.min(0.15, 0.03 * fillers.length);
      found.push({ first, last, end, score, hook, paused });
    }
  });

  found.sort((a, b) => b.score - a.score || a.first - b.first || a.last - b.last);
  const taken: (Stretch & { gist: ReturnType<typeof gist> })[] = [];
  for (const stretch of found) {
    if (taken.length >= count) break;
    const { first, last } = stretch;
    if (taken.some((t) => first <= t.last && last >= t.first)) continue;
    const mine = gist(words.slice(first, last + 1));
    if (taken.some((t) => sameThing(t.gist, mine))) continue;
    taken.push({ ...stretch, gist: mine });
  }
  const rests = restsAfter(words, quiet);
  return taken.map(({ first, last, end, score, hook, paused }) => ({
    ...cutAround(words, first, last, quiet, recordingMs, rests),
    lengthMs: words[last]!.cutEndMs - words[first]!.cutStartMs,
    title: titleOf(words.slice(first, end + 1)),
    score: Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000,
    reason: reasonOf(hook, paused),
  }));
}

/** A candidate by its first and last word, and the last word of its opening sentence. */
interface Stretch {
  first: number;
  last: number;
  end: number;
  score: number;
  hook: HookCandidate;
  paused: boolean;
}

function lostBetween(words: TranscriptWord[], from: number, to: number) {
  for (let i = from + 1; i <= to; i++)
    if (words[i]!.cutStartMs - words[i - 1]!.cutEndMs >= LOST_MS) return true;
  return false;
}

/**
 * How long it is quiet after each word. A recogniser's word times are off by up to a second beside a
 * long pause, so a silence belongs to the nearest word end, and a finished sentence counts as nearer.
 */
function pausesAfter(words: readonly TranscriptWord[], quiet: readonly Quiet[]) {
  const pauses = words.map(() => 0);
  let from = 0;
  for (const { sourceStartMs, sourceEndMs } of quiet) {
    while (from < words.length && words[from]!.sourceEndMs < sourceStartMs - 1000) from++;
    let best = -1,
      least = Infinity;
    for (let i = Math.max(0, from - 1); i < words.length; i++) {
      const word = words[i]!;
      if (word.sourceStartMs > sourceStartMs + 1000) break;
      const off = Math.abs(word.sourceEndMs - sourceStartMs);
      const cost = off + (isStop(word) ? 0 : /,$/.test(word.heard) ? 250 : 500);
      if (cost < least) [best, least] = [i, cost];
    }
    if (best >= 0) pauses[best] = Math.max(pauses[best]!, sourceEndMs - sourceStartMs);
  }
  return pauses;
}

/** A pause that ends a subject is long, and clearly longer than this speaker's usual full stop. */
function breakLength(words: TranscriptWord[], pauses: number[]) {
  const usual = pauses.filter((_, i) => isStop(words[i]!)).sort((a, b) => a - b);
  return Math.max(BREAK_MS, 1.6 * (usual[Math.floor(usual.length / 2)] ?? 0));
}

/** A new subject: a question or a long pause, then words the last few sentences did not use. */
function turnsAt(words: TranscriptWord[], beats: Beat[], i: number, afterBreak: boolean) {
  if (!i || !(afterBreak || beats[i]!.kinds.includes("question"))) return false;
  const span = (from: number, to: number) =>
    contentOf(words.slice(beats[from]!.words.first, beats[to]!.words.last + 1));
  const next = span(i, Math.min(beats.length - 1, i + 2));
  return shared(span(Math.max(0, i - 4), i - 1), next) === 0;
}

/** Quiet kept before the first word and after the last, so neither is clipped. */
const ROOM_MS = 250;
/** A rest this far inside a word's own time is still beside it. Further in, part of it was said. */
const SLIP_MS = 100;

/** The silence beside a word is sharper than the word's own time. Without one, cut halfway. */
function roomAround(
  words: readonly TranscriptWord[],
  first: number,
  last: number,
  quiet: readonly Quiet[],
  recordingMs: number,
): Quiet {
  const start = words[first]!.sourceStartMs,
    end = words[last]!.sourceEndMs;
  const before = words[first - 1]?.sourceEndMs ?? 0,
    after = words[last + 1]?.sourceStartMs ?? recordingMs;
  /** `outside` keeps to rests beyond the word, so neither the word nor a part of it is cut off. */
  const near = (at: number, from: number, to: number, outside: (q: Quiet) => boolean) =>
    quiet
      .filter((q) => q.sourceStartMs <= to + 300 && q.sourceEndMs >= from - 300)
      .filter(outside)
      // Of two silences close by, the longer one is the end of the sentence.
      .sort((a, b) => distance(a, at) - length(a) - distance(b, at) + length(b))[0];
  const left = near(
    start,
    before,
    start,
    (q) =>
      middle(q) < (start + words[first]!.sourceEndMs) / 2 && q.sourceStartMs <= start + SLIP_MS,
  );
  const right = near(
    end,
    end,
    after,
    (q) => middle(q) > (words[last]!.sourceStartMs + end) / 2 && q.sourceEndMs >= end - SLIP_MS,
  );
  return {
    sourceStartMs: left
      ? Math.max(left.sourceStartMs, left.sourceEndMs - ROOM_MS)
      : Math.max(0, start - ROOM_MS, Math.round((before + start) / 2)),
    sourceEndMs: right
      ? Math.min(right.sourceEndMs, right.sourceStartMs + ROOM_MS)
      : Math.min(recordingMs, end + ROOM_MS, Math.round((end + after) / 2)),
  };
}

/** A rest further than this from the end of a word does not follow it. */
const DRIFT_MS = 1200;

/**
 * The rest that follows each word, if one does. Beside quick speech a recogniser's times can drift
 * by more than half a second, and then the nearest rest is often another word's. The drift itself
 * changes slowly, so rests and words are matched in order, with as little change of it as possible.
 */
function restsAfter(words: readonly TranscriptWord[], quiet: readonly Quiet[]) {
  interface Match {
    word: number;
    rest: Quiet | null;
    drift: number;
    cost: number;
    before: Match | null;
  }
  /**
   * The word said just before this rest, when the next word starts right where the rest ends. Only
   * a hint, because times that drift can meet by chance.
   */
  const saidBefore = (rest: Quiet, from: number) => {
    const next = words.findIndex(
      (w, i) => i > from && Math.abs(w.sourceStartMs - rest.sourceEndMs) < SLIP_MS,
    );
    const word = words[next - 1];
    return word &&
      rest.sourceStartMs > word.sourceStartMs &&
      rest.sourceStartMs < word.sourceEndMs + SLIP_MS
      ? next - 1
      : -1;
  };
  let open: Match[] = [{ word: -1, rest: null, drift: 0, cost: 0, before: null }];
  let from = 0;
  for (const rest of quiet) {
    while (from < words.length && words[from]!.sourceEndMs < rest.sourceStartMs - DRIFT_MS) from++;
    const hinted = saidBefore(rest, from);
    const next = new Map<number, Match>();
    const add = (match: Match) => {
      const same = next.get(match.word);
      if (!same || match.cost < same.cost) next.set(match.word, match);
    };
    // A rest can also be a hesitation, or part of a word.
    for (const match of open) add({ ...match, cost: match.cost + 600 });
    for (let word = from; word < words.length; word++) {
      const said = words[word]!;
      const drift = rest.sourceStartMs - said.sourceEndMs;
      if (drift < -DRIFT_MS) break;
      const mark = isStop(said) ? 0 : /[,;:]$/.test(said.heard) ? 150 : word === hinted ? 250 : 500;
      for (const before of open)
        if (before.word < word) {
          const change = before.rest ? Math.abs(drift - before.drift) : 0;
          const cost = before.cost + mark + change + 0.3 * Math.abs(drift);
          add({ word, rest, drift, cost, before });
        }
    }
    const least = Math.min(...[...next.values()].map((m) => m.cost));
    open = [...next.values()].filter((m) => m.cost < least + 3000);
  }
  const rests: (Quiet | undefined)[] = words.map(() => undefined);
  let match: Match | null = open.reduce((a, b) => (b.cost < a.cost ? b : a));
  for (; match?.rest; match = match.before) rests[match.word] = match.rest;
  return rests;
}

/** Where to cut out these words: in the rests that go with them, or else in the nearest silence. */
function cutAround(
  words: readonly TranscriptWord[],
  first: number,
  last: number,
  quiet: readonly Quiet[],
  recordingMs: number,
  rests: readonly (Quiet | undefined)[],
): Quiet {
  const room = roomAround(words, first, last, quiet, recordingMs);
  /** A rest with the word on both sides of it is a breath in the middle of that word. */
  const beside = (word: TranscriptWord, q?: Quiet) =>
    q &&
    q.sourceStartMs > word.sourceStartMs + SLIP_MS &&
    q.sourceEndMs < word.sourceEndMs - SLIP_MS
      ? undefined
      : q;
  const before = beside(words[first]!, rests[first - 1]),
    after = beside(words[last]!, rests[last]);
  return {
    sourceStartMs: before
      ? Math.max(before.sourceStartMs, before.sourceEndMs - ROOM_MS)
      : room.sourceStartMs,
    sourceEndMs: after
      ? Math.min(after.sourceEndMs, after.sourceStartMs + ROOM_MS)
      : room.sourceEndMs,
  };
}

/** What is said between two pauses: a sentence, or more when they follow without a pause. */
export interface Sentence extends Quiet {
  text: string;
  /** Its words on the clock with the pauses cut. */
  cutStartMs: number;
  cutEndMs: number;
}
/** The sentences a short can be moved to, with the places of the ones it starts and ends on now. */
export interface Edges {
  sentences: Sentence[];
  first: number;
  last: number;
}

/**
 * Every sentence near enough to a short to start or end it. Its `source` times are where a short is
 * cut, which is always in a pause. The edges the short has now stay as they are.
 */
export function edgesAround(
  heard: readonly TranscriptWord[],
  quiet: readonly Quiet[],
  recordingMs: number,
  short: Quiet,
): Edges | null {
  const inside = heard.filter(
    (w) => w.sourceEndMs > short.sourceStartMs && w.sourceStartMs < short.sourceEndMs,
  );
  if (!inside.length) return null;
  const from = inside[0]!.cutStartMs - SHORT_MAX_MS,
    to = inside.at(-1)!.cutEndMs + SHORT_MAX_MS;
  const words = closeSentences(heard, pausesAfter(heard, quiet));
  const rests = restsAfter(words, quiet);
  const all: (Sentence & { startOff: number; endOff: number; pause: boolean })[] = [];
  let first = 0;
  words.forEach((word, last) => {
    if (!isStop(word) && last < words.length - 1) return;
    const said = words.slice(first, last + 1);
    const { cutStartMs } = said[0]!,
      { cutEndMs } = word;
    if (cutEndMs >= from && cutStartMs <= to) {
      const room = roomAround(words, first, last, quiet, recordingMs);
      const { sourceStartMs, sourceEndMs } = cutAround(
        words,
        first,
        last,
        quiet,
        recordingMs,
        rests,
      );
      const off = (edge: keyof Quiet, at: number) =>
        Math.min(Math.abs(at - short[edge]), Math.abs(room[edge] - short[edge]));
      all.push({
        ...{ sourceStartMs, sourceEndMs, cutStartMs, cutEndMs },
        text: said.map((w) => w.roman).join(" "),
        startOff: off("sourceStartMs", sourceStartMs),
        endOff: off("sourceEndMs", sourceEndMs),
        pause: !!rests[last] || last === words.length - 1,
      });
    }
    first = last + 1;
  });
  const least = (offs: number[]) => offs.indexOf(Math.min(...offs));
  const start = least(all.map((s) => s.startOff)),
    end = least(all.map((s) => s.endOff));
  all[start]!.sourceStartMs = short.sourceStartMs;
  all[end]!.sourceEndMs = short.sourceEndMs;

  const near: Edges = { sentences: [], first: 0, last: 0 };
  all.forEach(({ startOff: _, endOff: __, pause: ___, ...sentence }, i) => {
    const open = near.sentences.at(-1);
    // Without a pause between them, a cut there would fall inside a word.
    if (open && !all[i - 1]!.pause && i !== start && i - 1 !== end) {
      open.text += " " + sentence.text;
      open.sourceEndMs = sentence.sourceEndMs;
      open.cutEndMs = sentence.cutEndMs;
    } else near.sentences.push(sentence);
    if (i === start) near.first = near.sentences.length - 1;
    if (i === end) near.last = near.sentences.length - 1;
  });
  return near;
}

/** The short with other edges, or null when they are not sentence edges or it would not fit. */
export function moveShort<S extends Moment>(short: S, { sentences }: Edges, to: Quiet): S | null {
  const first = sentences.find((s) => s.sourceStartMs === to.sourceStartMs),
    last = sentences.find((s) => s.sourceEndMs === to.sourceEndMs);
  if (!first || !last) return null;
  const lengthMs = last.cutEndMs - first.cutStartMs;
  if (lengthMs < SHORT_MIN_MS || lengthMs > SHORT_MAX_MS) return null;
  const { sourceStartMs, sourceEndMs } = to;
  const reason = "You chose where it starts and ends.";
  return { ...short, sourceStartMs, sourceEndMs, lengthMs, reason };
}

const middle = (q: Quiet) => (q.sourceStartMs + q.sourceEndMs) / 2;
const length = (q: Quiet) => q.sourceEndMs - q.sourceStartMs;
const distance = (q: Quiet, at: number) => Math.max(0, q.sourceStartMs - at, at - q.sourceEndMs);

/** One short of a recording: its moment, and how far making it has come. */
export type Short = Moment & { id: string } & (
    | { state: "waiting" }
    | { state: "working" }
    | {
        state: "done";
        durationMs: number;
        /** The look it was drawn in. */
        made: string;
        /** Subjects to think about before posting it. */
        sensitive: string[];
        /** How many times it was made again. Each time has a film and words of its own. */
        take?: number;
        /** Why the last try at making it again failed. The film is the one before it. */
        problem?: string;
      }
    | { state: "failed"; message: string }
  );

/** Everything the screen and the command show while a recording is turned into shorts. */
export interface ShortsProgress {
  recordingMs: number;
  /** How much of the recording has been listened to. */
  heardMs: number;
  /** Best first. Empty until the whole recording has been heard. */
  shorts: Short[];
}
