import type { AnalyseSpeech, Beat, BeatKind, SpokenItem, TranscriptWord } from "../footage";
import { words as tokens } from "../text";
import { matchConcepts } from "./concepts";
import { isStatistic, spokenNumbers } from "./numbers";
import { scoreHooks } from "./hooks";

const ordinal =
  /^(first|firstly|second|secondly|third|fourth|pehla|pehli|doosra|doosri|dusra|dusri|teesra|teesri|tisra)$/;
const step = /^(pehle|phir|fir|then|next|finally|step)$/;
/** Words too common to say what a sentence is about, in English and Hinglish. */
export const stopWords = new Set(
  "a an the and or but if of to in on at for with by from as is are was were be been being am do does did have has had i me my we our you your he she it they them this that these those so very just also then than there here what which who when where why how all any some more most such only own same too can will would should could may might hai hain tha thi ho hona hoga hogi ka ki ke ko se me mein main mai par pe aur ya toh bhi hi na kya kyun kaise ye yeh wo woh iss uss ek kuch sab koi apna apne apni hum tum aap mera meri mere tera teri tere uska uski uske iska iski iske jo jab tab agar lekin phir abhi bas matlab".split(
    " ",
  ),
);

/**
 * Openings that ask even when the sentence ends in a full stop. "Which is why I quit." and "What is
 * important is to start." open the same way and do not ask, so those two words need more proof.
 */
const questionOrder = [
  /^(why|how|when|where) (do|does|did|is|are|was|were|can|could|should|would|will|have|has)\b/,
  /^(do|does|did|have|has|is|are|was|were|can|could|should|will|would) (i|you|we|they|he|she)\b/,
  /^(does|did|is|are|can|could|should|will|would) (it|this|that|there)\b/,
  /^(what|who) (do|does|did|can|could|should|would|will|have|has) (i|you|we|they|he|she|it|the|your|my|our)\b/,
  /^(what|who)( is| are| was| were|s) (the|a|your|my|our|his|her|their|this|that)\b(?!.*\b(is|are|was|were)\b)/,
  /^how (much|many|long|often)\b.*\b(do|does|did|can|should|will) (i|you|we|they|he|she|it)\b/,
];

function readBeat(ws: TranscriptWord[], offset: number, id: string): Beat {
  const t = ws.map((w) => tokens(w.roman).join(""));
  const text = t.join(" ");
  const spoken = spokenNumbers(ws, offset);
  const numbers = spoken.filter(isStatistic);
  const concepts = matchConcepts(ws, offset);
  const kinds: BeatKind[] = [];
  function item(first: number, end: number): SpokenItem | null {
    while (first < end && /^(and|aur|or|ya)$/.test(t[first]!)) first++;
    while (end > first && /^(hai|hain|tha|thi)$/.test(t[end - 1]!)) end--;
    const label = ws
      .slice(first, end)
      .map((w) => w.roman.replace(/^[("'“]+|[,.:;!?”')]+$/gu, ""))
      .join(" ")
      .trim();
    if (!label) return null;
    if (label.length > 24) {
      // Keep whole words and their provenance when a clause is longer than a label.
      return end - first > 1 ? item(first, end - 1) : null;
    }
    return { words: { first: first + offset, last: end - 1 + offset }, label };
  }
  function pair(a: number, b: number, c: number, d: number) {
    const left = item(a, b),
      right = item(c, d);
    return left && right ? { left, right } : null;
  }
  function compare() {
    const before = t.findIndex((w) => /^(before|pehle|pahle)$/.test(w));
    const after = t.findIndex((w) => /^(after|ab|now)$/.test(w));
    if (before >= 0 && after > before) return pair(before + 1, after, after + 1, t.length);
    for (let i = 1; i < t.length; i++) {
      const word = t[i]!,
        next = t[i + 1] ?? "";
      if (/^(vs|versus|instead|compared|rather|ya)$/.test(word)) {
        const extra = /^(than|of|to|with|phir|fir)$/.test(next) ? 1 : 0;
        return pair(0, i, i + 1 + extra, t.length);
      }
      if (word === "than") {
        const verb = t.slice(0, i).findIndex((w) => /^(is|was|are|were|costs|saves)$/.test(w));
        return pair(0, verb > 0 ? verb : i, i + 1, t.length);
      }
      if (word === "se") {
        if (/^(zyada|jyada|kam|behtar|better|tez|sasta|mehenga)$/.test(next)) {
          // "A B se sasta hai" keeps the subject first. "A se sasta B" puts it last.
          if (i === 1) return pair(i + 2, t.length, 0, i);
          return pair(0, i - 1, i - 1, i);
        }
        if (spoken.length >= 2) {
          const left = spoken.find((n) => n.words.last - offset < i);
          const right = spoken.find((n) => n.words.first - offset > i);
          if (left && right)
            return pair(
              left.words.first - offset,
              left.words.last - offset + 1,
              right.words.first - offset,
              right.words.last - offset + 1,
            );
        }
      }
      if (word === "to" && spoken.length >= 2)
        return pair(t[0] === "from" ? 1 : 0, i, i + 1, t.length);
    }
    return null;
  }
  const comparison = compare();
  const markers = t.flatMap((w, i) =>
    ordinal.test(w) ||
    step.test(w) ||
    (w === "number" && /^(one|two|three|[123])$/.test(t[i + 1] ?? ""))
      ? [i]
      : [],
  );
  // "Main pehle yahi karta tha" means "earlier", so a lone "pehle" is not a step.
  const process =
    markers.some((i) => step.test(t[i]!)) && !(markers.length === 1 && t[markers[0]!] === "pehle");
  const items: SpokenItem[] = [];
  function add(start: number, end: number) {
    const part = item(start, end);
    if (part) items.push(part);
  }
  if (!comparison) {
    if (markers.length >= 2 || process) {
      const first = markers[0]!;
      if (first > 0 && process) add(0, first);
      markers.forEach((m, i) =>
        add(
          m +
            ((t[m] === "step" || t[m] === "number") && /^(one|two|three|\d+)$/.test(t[m + 1] ?? "")
              ? 2
              : 1),
          markers[i + 1] ?? t.length,
        ),
      );
    } else {
      const intro = ws.findIndex(
        (w, i) => /:$/.test(w.roman) || /^(things|cheezein|cheez|steps|items)$/.test(t[i]!),
      );
      let start = intro + 1;
      for (let i = start; i < t.length; i++) {
        if (/^(aur|and)$/.test(t[i]!)) {
          add(start, i);
          start = i + 1;
        } else if (/[,;]$/.test(ws[i]!.roman)) {
          add(start, i + 1);
          start = i + 1;
        }
      }
      add(start, t.length);
      if (items.length < 3 && intro < 0) items.length = 0;
    }
  }
  if (items.length < 2) items.length = 0;
  // "When that account was empty, I cooked at home." opens like a question and is not one.
  const stated = /\.["'”)]?$/.test(ws.at(-1)!.heard);
  // The recogniser also ends real questions with a full stop. Their word order still asks.
  const asks = !ws.some((w) => /,$/.test(w.heard)) && questionOrder.some((p) => p.test(text));
  if (
    ws.some((w) => /\?/.test(w.heard + w.roman)) ||
    /^(kya|kyun|kyu|kaise|kaun|kab|kahan|kitn[aei])\b|\b(do|have|can|are) you\b/.test(text) ||
    asks ||
    (!stated &&
      /^(why|what|how|who|which|when|where|should|can|does|did|are|is|will|would)\b/.test(text)) ||
    (ws.length <= 12 && t.includes("kya"))
  )
    kinds.push("question");
  if (numbers.length) kinds.push("number");
  if (comparison) kinds.push("compare");
  if (items.length) kinds.push(process ? "process" : "list");
  const negative = t.findIndex((w) =>
    /^(nahi|nahin|nhi|mat|never|no|not|false|galat|wrong|dont|cant|isnt)$/.test(w),
  );
  if (negative >= 0) {
    if (ws.length <= 8 || negative <= 2) kinds.push("verdict_no");
  } else if (
    ws.length <= 6 &&
    /\b(yes|haan|obviously|definitely|exactly|great|amazing|best|accha|sahi|bilkul|chahiye)\b/.test(
      text,
    )
  )
    kinds.push("verdict_yes");
  if (/\b(really|very|bahut|sabse|most|every single|always|hamesha|zaroor|must)\b/.test(text))
    kinds.push("emphasis");
  if (!kinds.length) kinds.push("statement");
  let emphasis = offset,
    best = -1;
  t.forEach((word, i) => {
    const index = i + offset;
    const score =
      i === negative
        ? 30
        : numbers.some((n) => n.words.first === index)
          ? 25
          : stopWords.has(word)
            ? 0
            : Math.min(9, word.length) + (concepts.some((c) => c.word === index) ? 6 : 0);
    if (score > best) {
      best = score;
      emphasis = index;
    }
  });
  return {
    id,
    words: { first: offset, last: offset + ws.length - 1 },
    kinds,
    numbers,
    items,
    comparison,
    concepts,
    emphasis,
  };
}

/** Split on sentence ends and breaths, bounding unpunctuated thoughts like the kit. */
export const analyseSpeech: AnalyseSpeech = ({ words }) => {
  const beats: Beat[] = [];
  let start = 0;
  words.forEach((w, i) => {
    const next = words[i + 1];
    if (
      !next ||
      /[.?!।]["'”)]?$/.test(w.heard) ||
      /[.?!]["'”)]?$/.test(w.roman) ||
      next.cutStartMs - w.cutEndMs >= 700 ||
      i - start >= 17 ||
      next.cutStartMs - words[start]!.cutStartMs > 9000
    ) {
      beats.push(readBeat(words.slice(start, i + 1), start, "B" + String(beats.length + 1)));
      start = i + 1;
    }
  });
  return { beats, hookCandidates: scoreHooks(words, beats) };
};
