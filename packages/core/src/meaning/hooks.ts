import type { Beat, HookCandidate, TranscriptWord } from "../footage";
import { words as tokens } from "../text";

const round = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000;
const incomplete =
  /^(second|third|doosra|dusra|teesra|next|phir)\b|\b(and|aur|but|or|ya|because|kyunki|then|phir)$/;

/** Reject dangling continuations and unanswered questions as closing lines. */
export function resolved(line: string, beat: Beat) {
  return (
    !beat.kinds.includes("question") &&
    !/[,;:…-]$/.test(line) &&
    !incomplete.test(tokens(line).at(-1) ?? "") &&
    (beat.items.length > 1 || !/^(first|pehla|pehli)\b/i.test(line))
  );
}

/** Score only observable transcript signals, keeping scores in sentence order. */
export function scoreHooks(words: TranscriptWord[], beats: Beat[]): HookCandidate[] {
  return beats.map((b, i) => {
    const ws = words.slice(b.words.first, b.words.last + 1);
    const first = ws[0]!,
      last = ws.at(-1)!;
    const line = ws.map((w) => w.roman).join(" ");
    const text = tokens(line).join(" ");
    const opening = ws
      .filter((w) => w.cutStartMs - first.cutStartMs < 2000)
      .map((w) => w.roman)
      .join(" ")
      .toLowerCase();
    const reasons: string[] = [];
    let strength = 0.28;
    function signal(test: boolean, score: number, why: string) {
      if (test) {
        strength = Math.max(strength, score);
        reasons.push(why);
      }
    }
    const question = b.kinds.includes("question");
    signal(question, 0.93, "Direct question");
    signal(
      b.numbers.some((n) => words[n.words.first]!.cutStartMs - first.cutStartMs < 2000),
      0.86,
      "Concrete number in the first two seconds",
    );
    signal(!!b.comparison, 0.88, "Contrast or before and after");
    signal(
      /\b(never|nobody|secret|actually|wrong|galat|sirf|only|double|shocking|impossible|myth|surprising|believe|unexpected|free)\b/.test(
        opening,
      ) || /!$/.test(line),
      0.82,
      "Unexpected claim",
    );
    signal(
      ws.length <= 12 &&
        /^(try|use|stop|start|follow|save|open|turn|make|skip|dekho|suno|karo|rakho|seekho|apnao)\b|\b(karo|kijiye|dekho)$/.test(
          text,
        ),
      0.8,
      "One-line instruction",
    );
    const dependent =
      /^(aur|and|but|lekin|also|so|toh|then|because|kyunki|uske|iske|that|it|this is why)\b/.test(
        text,
      );
    const fragment =
      incomplete.test(text) ||
      (!b.items.length && /^(first|pehla|pehli|step one|number one)\b/.test(text));
    const stumble = /\b(?:um+|uh+|erm|sorry|oops|retake)\b|\b(\w+) \1\b/.test(text);
    if (dependent) reasons.push("Needs earlier context");
    if (fragment) reasons.push("Unfinished list or thought");
    if (stumble) reasons.push("Filler or repeated word");
    if (!reasons.length) reasons.push("Plain statement");
    if (fragment || dependent || stumble) strength *= 0.35;
    const standalone = fragment || dependent || stumble ? 0.15 : ws.length === 1 ? 0.55 : 0.95;
    const answer = beats.slice(i + 1, i + 4).find((other) => !other.kinds.includes("question"));
    const related =
      answer && answer.concepts.some((c) => b.concepts.some((o) => o.name === c.name));
    const payoff = fragment
      ? 0.1
      : answer
        ? related || answer.numbers.length || answer.kinds.some((k) => k.startsWith("verdict"))
          ? 0.95
          : 0.72
        : question
          ? 0.1
          : 0.6;
    reasons.push(
      answer
        ? "Following statement " + answer.id + " offers a possible payoff"
        : question
          ? "No following answer"
          : "Self-contained close",
    );
    const pace = (1000 * ws.length) / (last.cutEndMs - first.cutStartMs);
    const confidence = ws.reduce((sum, w) => sum + w.confidence, 0) / ws.length;
    const pauses = ws.filter((w, k) => k > 0 && w.cutStartMs - ws[k - 1]!.cutEndMs > 350).length;
    const delivery = round(
      0.6 * confidence +
        0.25 * round(1 - Math.abs(pace - 3) / 3) +
        0.15 / (1 + pauses) -
        (stumble ? 0.35 : 0),
    );
    reasons.push(
      `${pace.toFixed(1)} words/s, confidence ${confidence.toFixed(2)}, ${pauses} pauses. Pitch, volume and eye contact unavailable.`,
    );
    const scores = { strength: round(strength), standalone, payoff, delivery };
    return {
      sourceStartMs: first.sourceStartMs,
      sourceEndMs: last.sourceEndMs,
      firstWords: line.slice(0, 80).trim(),
      scores,
      total: round(0.4 * scores.strength + 0.25 * standalone + 0.2 * payoff + 0.15 * delivery),
      reasons,
    };
  });
}
