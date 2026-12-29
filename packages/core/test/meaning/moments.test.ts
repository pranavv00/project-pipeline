import { expect, it } from "vitest";
import type { Transcript, TranscriptWord } from "../../src/footage";
import {
  analyseSpeech,
  chooseMoments,
  edgesAround,
  moveShort,
  type MomentRequest,
  type Quiet,
} from "../../src/meaning";

const STEP = 400;

/**
 * Speech at 2.5 words a second. "|" is a long pause, which the cut removes; the recording keeps it.
 * "/" is a short one after a sentence. "~" is ten seconds the recogniser could not make out.
 */
function speak(...lines: string[]) {
  const words: TranscriptWord[] = [];
  const quiet: Quiet[] = [];
  let source = 1000,
    cut = 0;
  for (const token of lines.join(" ").split(/\s+/)) {
    if (token === "|" || token === "/") {
      const rest = token === "|" ? 2000 : 300;
      quiet.push({ sourceStartMs: source - 40, sourceEndMs: source - 40 + rest });
      source += rest;
    } else if (token === "~") {
      source += 10_000;
      cut += 10_000;
    } else {
      const length = STEP - 40;
      words.push({
        ...{ heard: token, roman: token, language: "en", confidence: 0.95, corrected: false },
        ...{ sourceStartMs: source, sourceEndMs: source + length },
        ...{ cutStartMs: cut, cutEndMs: cut + length },
      } as TranscriptWord);
      source += STEP;
      cut += STEP;
    }
  }
  const choose = (request: Partial<MomentRequest> = {}) =>
    chooseMoments(words, { count: 5, targetMs: 30_000, ...request }, quiet, source).map((m) => ({
      ...m,
      text: words
        .filter((w) => w.sourceStartMs >= m.sourceStartMs && w.sourceEndMs <= m.sourceEndMs)
        .map((w) => w.heard)
        .join(" "),
    }));
  return { choose, quiet, words, recordingMs: source };
}

const HABIT =
  "Why do most people quit a new habit in the second week? The early reward is gone and it starts to feel like work. People who keep going make the habit tiny. They read one page or do one push up every single day.";
const MONEY =
  "40 percent of my salary disappeared before the tenth of the month. I wrote down every payment for thirty days. Food delivery was the biggest one by far. I moved that amount to another account and cooked at home when it was empty.";
const SLEEP =
  "Never keep your phone next to your bed. I bought a cheap alarm clock and left the phone in the kitchen. The first three nights were strange. By the weekend I was falling asleep twenty minutes faster than before.";
const CHAT = "Um and the train was late so we waited there. And then it was fine anyway.";

it("gives whole topics back, best first, with no overlap", () => {
  const moments = speak(
    CHAT,
    "|",
    HABIT,
    "|",
    CHAT,
    "|",
    MONEY,
    "|",
    CHAT,
    "|",
    SLEEP,
    "|",
  ).choose();
  expect(moments.map((m) => m.text).sort()).toEqual([HABIT, MONEY, SLEEP].sort());
  expect(moments.map((m) => m.score)).toEqual(moments.map((m) => m.score).sort((a, b) => b - a));
  const inOrder = [...moments].sort((a, b) => a.sourceStartMs - b.sourceStartMs);
  for (let i = 1; i < inOrder.length; i++)
    expect(inOrder[i]!.sourceStartMs).toBeGreaterThanOrEqual(inOrder[i - 1]!.sourceEndMs);
});

it("gives only as many as asked, and they are the best of the longer list", () => {
  const talk = speak(HABIT, "|", MONEY, "|", SLEEP, "|");
  expect(talk.choose({ count: 2 })).toEqual(talk.choose({ count: 5 }).slice(0, 2));
  expect(talk.choose({ count: 2 })).toHaveLength(2);
});

it("keeps a moment inside the longest and shortest length", () => {
  const talk = speak(HABIT, MONEY, SLEEP, HABIT.replace("habit", "sport"));
  for (const targetMs of [16_000, 20_000, 45_000])
    for (const m of talk.choose({ targetMs })) {
      expect(m.lengthMs).toBeLessThanOrEqual(targetMs);
      expect(m.lengthMs).toBeGreaterThanOrEqual(15_000);
    }
  expect(speak("Why do people quit? It feels like work.").choose()).toEqual([]);
  expect(speak(HABIT).choose({ targetMs: 10_000 })).toEqual([]);
});

it("takes one of two tellings of the same thing", () => {
  const again =
    "Why do people quit a new habit in the second week? Because the reward is gone and it feels like work. So make the habit tiny and keep going. Read one page every single day or do one push up, that is all.";
  const moments = speak(HABIT, "|", MONEY, "|", again, "|").choose();
  expect(moments.filter((m) => m.text.includes("second week"))).toHaveLength(1);
  expect(moments.some((m) => m.text === MONEY)).toBe(true);
});

it("finds nothing in small talk, in silence, or where every opening leans on what came before", () => {
  expect(speak(CHAT, "|", CHAT, "|", CHAT, "|", CHAT).choose()).toEqual([]);
  expect(chooseMoments([], { count: 3, targetMs: 30_000 }, [], 60_000)).toEqual([]);
  expect(speak(HABIT.replace("Why do", "And why do")).choose()).toEqual([]);
});

it("never ends on a question or half a sentence", () => {
  const [moment, ...rest] = speak(
    HABIT,
    "But what happens after that second month? And then",
    "~",
  ).choose();
  expect(moment!.text).toBe(HABIT);
  expect(rest).toEqual([]);
});

it("does not take a sentence for a question because of its first word", () => {
  const plain =
    "When the account was empty we cooked at home. The food was good and it took no time at all. We wrote it down every evening for a month. It felt easy after the first two weeks had gone by.";
  expect(speak(plain, "|").choose()).toEqual([]);
  expect(speak(plain.replace("home.", "home?"), "|").choose()).toHaveLength(1);
});

it("never runs across a stretch nobody could make out", () => {
  const [one, two] = HABIT.split(" The early ") as [string, string];
  expect(speak(one, "~ The early", two).choose({ targetMs: 60_000 })).toEqual([]);
});

it("stops at the end of a subject instead of filling the time with the next one", () => {
  const [first] = speak(HABIT, "|", MONEY, "|").choose({ targetMs: 60_000, count: 1 });
  expect([HABIT, MONEY]).toContain(first!.text);
});

it("reads Hinglish the same way", () => {
  const paisa =
    "Kya aap jaante hain salary mahine ke beech mein kyun khatam ho jaati hai? Maine tees din tak har kharcha likha. Sabse zyada paisa khaana order karne mein gaya. Ab woh paisa pehli taareekh ko alag account mein jaata hai.";
  const neend =
    "Sirf ek galat aadat aapki neend kharaab karti hai, aur woh phone hai. Maine ek sasti alarm ghadi kharidi aur phone kitchen mein chhod diya. Pehli teen raatein ajeeb lagi. Ek hafte mein neend bees minute jaldi aane lagi.";
  const moments = speak("Haan toh chalo shuru karte hain.", "|", paisa, "|", neend, "|").choose();
  expect(moments.map((m) => m.text)).toEqual(expect.arrayContaining([paisa, neend]));
  expect(moments.find((m) => m.text === paisa)!.reason).toContain("a direct question");
});

it("ends sentences at the pauses when the recogniser wrote no full stops", () => {
  const bare = (text: string) => text.toLowerCase().replace(/[.?,]/g, "").split(" ");
  const quiet = (text: string) =>
    text
      .split(/(?<=[.?]) /)
      .map((line) => bare(line).join(" "))
      .join(" | ");
  const [moment] = speak(
    quiet(MONEY),
    "|",
    quiet(MONEY),
    "|",
    quiet(HABIT),
    "|",
    quiet(SLEEP),
  ).choose();
  expect(moment).toBeDefined();
  const lines = [HABIT, MONEY, SLEEP]
    .flatMap((t) => t.split(/(?<=[.?]) /))
    .map((l) => bare(l).join(" "));
  expect(lines.some((line) => moment!.text.startsWith(line))).toBe(true);
  expect(lines.some((line) => moment!.text.endsWith(line))).toBe(true);
});

it("cuts in the silence beside a word, even when the word's own time is off", () => {
  const { words, quiet } = speak(CHAT, "|", HABIT, "|", CHAT);
  const [before, after] = quiet as [Quiet, Quiet];
  const late = words.map((w) => ({
    ...w,
    sourceStartMs: w.sourceStartMs + 150,
    sourceEndMs: w.sourceEndMs + 150,
  })) as TranscriptWord[];
  const [moment] = chooseMoments(late, { count: 1, targetMs: 30_000 }, quiet, 120_000);
  expect(moment).toMatchObject({
    sourceStartMs: before.sourceEndMs - 250,
    sourceEndMs: after.sourceStartMs + 250,
  });
});

it("titles a moment with its first words and explains it from what was measured", () => {
  const [question] = speak(HABIT, "|").choose();
  expect(question!.title).toBe("Why do most people quit a new habit in the second week?");
  expect(question!.reason).toMatch(/^It opens with a direct question, .*finished sentence/);
  const long = MONEY.replace(
    "before the tenth of the month",
    "long before the tenth day of the very same month",
  );
  const [figure] = speak(long, "|").choose();
  expect(figure!.title).toMatch(/^40 percent of my salary .*\w…$/);
  expect(figure!.title.length).toBeLessThanOrEqual(65);
  expect(figure!.reason).toContain("a number in its first two seconds");
  for (const { reason } of [question!, figure!]) expect(reason).not.toMatch(/viral|views|score/i);
});

it("chooses from three hours of speech in a moment", () => {
  const hour = Array.from({ length: 220 }, (_, i) =>
    [HABIT, MONEY, SLEEP][i % 3]!.replaceAll(
      /\b[a-z]{5,}\b/g,
      (w) => w + "abcdefghij"[i % 10]! + "klmnopqrst"[Math.floor(i / 10) % 10]!,
    ),
  );
  const talk = speak(...hour.flatMap((text) => [text, "|"]));
  expect(talk.words.length).toBeGreaterThan(8000);
  const began = performance.now();
  expect(talk.choose({ count: 10 })).toHaveLength(10);
  expect(performance.now() - began).toBeLessThan(5000);
});

it("never cuts off a short first or last word that has a longer pause on its other side", () => {
  const { words } = speak(HABIT);
  const [first, last] = [words[0]!, words.at(-1)!];
  // The first word is 250 ms long, and the pause after it is longer than the one before.
  first.sourceEndMs = (first.sourceStartMs + 250) as typeof first.sourceEndMs;
  for (const w of words.slice(1)) {
    w.sourceStartMs = (w.sourceStartMs + 700) as typeof w.sourceStartMs;
    w.sourceEndMs = (w.sourceEndMs + 700) as typeof w.sourceEndMs;
  }
  last.sourceStartMs = (last.sourceEndMs - 250) as typeof last.sourceStartMs;
  const quiet: Quiet[] = [
    { sourceStartMs: first.sourceStartMs - 500, sourceEndMs: first.sourceStartMs },
    { sourceStartMs: first.sourceEndMs, sourceEndMs: words[1]!.sourceStartMs },
    { sourceStartMs: last.sourceStartMs - 900, sourceEndMs: last.sourceStartMs },
    { sourceStartMs: last.sourceEndMs, sourceEndMs: last.sourceEndMs + 400 },
  ];
  const [moment] = chooseMoments(words, { count: 1, targetMs: 40_000 }, quiet, 120_000);
  expect(moment!.sourceStartMs).toBeLessThanOrEqual(first.sourceStartMs);
  expect(moment!.sourceEndMs).toBeGreaterThanOrEqual(last.sourceEndMs);
});

it.each([
  ["Why do most people fail in business.", true],
  ["How much money should I save every month.", true],
  ["Should I quit my job this year.", true],
  ["When that account was empty I cooked at home.", false],
  ["What I learned was simple.", false],
  ["Which is why I quit my job last year.", false],
  ["What is important is that people start small.", false],
  ["What does not kill us makes us stronger.", false],
  ["Should you need help, write to me.", false],
  ["Do it before the week is over.", false],
  ["What's the point of saving money.", true],
  ["Do we really need a budget.", true],
  ["Have they ever paid us back.", true],
])("tells a question from a statement when both end in a full stop: %s", (line, asked) => {
  const { words } = speak(line);
  const { beats } = analyseSpeech({ words, gaps: [] } as unknown as Transcript);
  expect(beats[0]!.kinds.includes("question")).toBe(asked);
});

it("does not take the rest inside a long spoken number for the start or end of it", () => {
  const { words } = speak(HABIT);
  const [first, last] = [words[0]!, words.at(-1)!];
  const rest = (from: number) => ({ sourceStartMs: from, sourceEndMs: from + 40 });
  const inside = [rest(first.sourceStartMs + 110), rest(last.sourceEndMs - 150)];
  const cut = (quiet: Quiet[]) =>
    chooseMoments(words, { count: 1, targetMs: 30_000 }, quiet, 60_000).map((m) => [
      m.sourceStartMs,
      m.sourceEndMs,
    ]);
  expect(cut(inside)).toEqual(cut([]));
  expect(cut([])).toHaveLength(1);
});

/** The words cut out by these edges, and whether an edge falls inside a word. */
function said({ words }: ReturnType<typeof speak>, { sourceStartMs, sourceEndMs }: Quiet) {
  const inside = (ms: number) => words.some((w) => w.sourceStartMs < ms && ms < w.sourceEndMs);
  expect([inside(sourceStartMs), inside(sourceEndMs)]).toEqual([false, false]);
  return words
    .filter((w) => w.sourceStartMs >= sourceStartMs && w.sourceEndMs <= sourceEndMs)
    .map((w) => w.heard)
    .join(" ");
}

it("moves a short's edges by whole sentences and never into a word", () => {
  const breaths = (text: string) => text.replace(/([.?]) /g, "$1 / ");
  const talk = speak(breaths(CHAT), "|", breaths(HABIT), "|", breaths(CHAT));
  const [short] = talk.choose();
  const near = edgesAround(talk.words, talk.quiet, talk.recordingMs, short!)!;
  const { sentences, first, last } = near;
  expect(sentences[first]!.text).toMatch(/^Why do most people .*week\?$/);
  expect(sentences[last]!.text).toMatch(/^They read .*day\.$/);
  const moved = (from: number, to: number) =>
    moveShort(short!, near, {
      sourceStartMs: sentences[from]!.sourceStartMs,
      sourceEndMs: sentences[to]!.sourceEndMs,
    })!;
  const [opening, ...rest] = HABIT.split(/(?<=[.?]) /);
  expect(said(talk, moved(first + 1, last))).toBe(rest.join(" "));
  expect(said(talk, moved(first, last - 1))).toBe([opening, ...rest.slice(0, -1)].join(" "));
  expect(said(talk, moved(first - 1, last))).toBe("And then it was fine anyway. " + HABIT);
  expect(said(talk, moved(first, last + 1))).toBe(
    HABIT + " Um and the train was late so we waited there.",
  );
  // The sentences are found again from the edges it was moved to.
  const again = edgesAround(talk.words, talk.quiet, talk.recordingMs, moved(first + 1, last - 1))!;
  expect(again.sentences[again.first]!.text).toBe(sentences[first + 1]!.text);
  expect(again.sentences[again.last]!.text).toBe(sentences[last - 1]!.text);
});

it("refuses edges that make a short too short or too long, or that are no sentence's", () => {
  const talk = speak(
    CHAT,
    "|",
    HABIT,
    "|",
    ...Array<string>(6).fill(MONEY.replaceAll(". ", ". / ") + " |"),
  );
  const [short] = talk.choose();
  const near = edgesAround(talk.words, talk.quiet, talk.recordingMs, short!)!;
  const { sentences } = near;
  const lengths = new Set<boolean>();
  for (const [i, from] of sentences.entries())
    for (const to of sentences.slice(i)) {
      const lengthMs = to.cutEndMs - from.cutStartMs;
      const edges = { sourceStartMs: from.sourceStartMs, sourceEndMs: to.sourceEndMs };
      const fits = lengthMs >= 5000 && lengthMs <= 89_400;
      lengths.add(fits);
      expect(moveShort(short!, near, edges)?.lengthMs).toBe(fits ? lengthMs : undefined);
    }
  expect(lengths).toEqual(new Set([true, false]));
  const { sourceStartMs, sourceEndMs } = short!;
  expect(moveShort(short!, near, { sourceStartMs: sourceStartMs + 7, sourceEndMs })).toBeNull();
  expect(
    moveShort(short!, near, { sourceStartMs: sourceEndMs, sourceEndMs: sourceStartMs }),
  ).toBeNull();
});

it("offers no edge between two sentences said without a pause", () => {
  const talk = speak(CHAT, "|", HABIT.replace("week? ", "week? / "), "|", CHAT);
  const [short] = talk.choose();
  const near = edgesAround(talk.words, talk.quiet, talk.recordingMs, short!)!;
  expect(near.sentences.map((s) => s.text)).toEqual([CHAT, ...HABIT.split(/(?<=\?) /), CHAT]);
  expect([near.first, near.last]).toEqual([1, 2]);
});

it("cuts in the right pause when the recogniser's times drift", () => {
  // Heard in a real recording: from "month." on, each word is up to 0.7 s later than it says.
  const times: [string, number, number][] = [
    ...([
      ["of", 64837, 64967],
      ["the", 64967, 65157],
      ["month.", 65157, 65687],
    ] as const),
    ...([
      ["When", 65687, 65937],
      ["that", 65937, 66467],
      ["account", 66467, 66657],
    ] as const),
    ...([
      ["was", 66657, 66847],
      ["empty,", 66847, 67307],
      ["I", 67307, 67367],
    ] as const),
    ...([
      ["cooked", 67367, 67757],
      ["at", 67757, 68057],
      ["home.", 68057, 68337],
    ] as const),
    ...([
      ["Within", 68337, 68727],
      ["3", 68727, 68917],
      ["months", 68917, 69307],
    ] as const),
    ...([
      ["I", 69307, 69367],
      ["had", 69367, 69607],
      ["saved.", 69607, 72297],
    ] as const),
  ].map(([word, from, to]) => [word, from, to]);
  const words = times.map(([word, from, to]) => ({
    ...{ heard: word, roman: word, sourceStartMs: from, sourceEndMs: to },
    ...{ cutStartMs: from, cutEndMs: to },
  })) as TranscriptWord[];
  const quiet = [
    [66111, 66470],
    [67840, 68060],
    [68974, 69228],
    [72387, 73895],
  ].map(([sourceStartMs, sourceEndMs]) => ({ sourceStartMs, sourceEndMs }) as Quiet);
  const short = { sourceStartMs: 64800, sourceEndMs: 72637 };
  const { sentences } = edgesAround(words, quiet, 95_000, short)!;
  expect(sentences.map((s) => [s.text, s.sourceStartMs, s.sourceEndMs])).toEqual([
    ["of the month.", 64800, 66361],
    ["When that account was empty, I cooked at home.", 66220, 69224],
    ["Within 3 months I had saved.", 68978, 72637],
  ]);
});

it("keeps a short opening word that is followed by a hesitation", () => {
  // No pause after "anyway.", and one after "Why": the first is the full stop, the second is not.
  const talk = speak(CHAT, HABIT.replace("Why do", "Why / do"), "|", CHAT);
  expect(talk.choose({ count: 1 })[0]!.text).toMatch(/^Why do most people/);
});
