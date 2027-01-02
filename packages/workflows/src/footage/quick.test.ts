import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Transcript, type EditPlan } from "@studio/core";
import { ffmpeg } from "@studio/media/ffmpeg";
import { DEMO_WORDS, makeClip, patternRenderer, placedTranscriber } from "./fixture";
import { explainHold, quickEdit, type QuickEdit } from "./quick";
import { correctedWords, keepCorrections, readHeard, wordsState } from "./words";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "quick-edit-"));
  await makeClip(join(dir, "clip.mp4"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const edit = (name: string, words: string, look?: "minimal" | "data", steps: number[] = []) =>
  quickEdit(
    join(dir, "clip.mp4"),
    join(dir, name),
    join(dir, name + ".mp4"),
    { language: "hinglish", ...(look && { look }) },
    (step) => steps.push(step),
    {
      transcriber: placedTranscriber(words, join(dir, name + ".json")),
      reelRenderer: patternRenderer,
    },
  );

it("leaves a finished film in the look asked for, and names a sensitive subject", async () => {
  const steps: number[] = [];
  const made = await edit(
    "whole",
    DEMO_WORDS.replace("Yahi sach", "Election sach"),
    "minimal",
    steps,
  );
  expect(made).toMatchObject({ made: "minimal", sensitive: ["election"] });
  expect(made.removedMs).toBeGreaterThan(500);
  expect(steps).toEqual([1, 2, 3]);
  await ffmpeg(["-v", "error", "-xerror", "-i", join(dir, "whole.mp4"), "-f", "null", "-"]);
}, 180_000);

it("says what a look needs when the speech does not have it", async () => {
  const words =
    "Kya aap jaante hain kitna paisa bacha hai? Bahut saara rupaya. Yahi sach hai, aur yahi sabse bada sawaal hai.";
  await expect(edit("unfit", words, "data")).rejects.toThrow("The data look needs a number");
}, 180_000);

it("makes the film again with corrected words, without listening again", async () => {
  const folder = join(dir, "fixed");
  const listener = placedTranscriber(DEMO_WORDS, join(dir, "fixed.json"));
  // The fifth word was too unclear to show, as whisper.cpp reports one.
  const transcribe = vi.fn(async (input: Parameters<typeof listener.transcribe>[0]) => {
    const heard = await listener.transcribe(input);
    const { cutStartMs, cutEndMs } = heard.words[4]!;
    return Transcript.parse({
      ...heard,
      words: heard.words.filter((_, i) => i !== 4),
      gaps: [{ cutStartMs, cutEndMs, why: "low_confidence", detail: "kidna" }],
    });
  });
  const plans: EditPlan[] = [];
  const run = (request: Parameters<typeof quickEdit>[3]) =>
    quickEdit(join(dir, "clip.mp4"), folder, join(dir, "fixed.mp4"), request, undefined, {
      transcriber: { transcribe },
      reelRenderer: () => {
        const pattern = patternRenderer();
        return {
          ...pattern,
          run: (job) => {
            if (job.kind === "beat") plans.push(job.plan);
            return pattern.run(job);
          },
        };
      },
    });
  const clear = () =>
    Promise.all(["db", "objects"].map((name) => rm(join(folder, name), { recursive: true })));
  const captions = () => {
    const { captions, transcript } = plans.at(-1)!;
    return captions.groups
      .flatMap((g) => transcript.words.slice(g.words.first, g.words.last + 1))
      .map((w) => w.roman)
      .join(" ");
  };

  const first = await run({ language: "hinglish" });
  expect(captions()).toBe(DEMO_WORDS.replace("kitna ", ""));
  const heard = (await readHeard(folder, "hinglish"))!.transcript;
  expect(heard.words[4]).toMatchObject({ roman: "kidna", confidence: 0 });

  const words = DEMO_WORDS.replace("40", "14").replace("sach", "chunav").split(" ");
  const stale = async (film: QuickEdit) => (await wordsState(folder, "hinglish", film.words)).stale;
  expect(await stale(first)).toBe(false);
  await keepCorrections(folder, "hinglish", { ...words });
  expect(await stale(first)).toBe(true);
  await clear();
  const again = await run({ language: "hinglish", keep: first.made });
  expect(await stale(again)).toBe(false);
  expect(transcribe).toHaveBeenCalledTimes(1);
  expect(captions()).toBe(words.join(" "));
  // The figure on screen and the note about the subject read the corrected words too.
  expect(plans.at(-1)!.beats.flatMap((b) => b.numbers)).toMatchObject([{ value: 1_400_000 }]);
  expect(first.sensitive).toEqual([]);
  expect(again).toMatchObject({ made: first.made, sensitive: ["election"] });
  const times = (t: Transcript) => t.words.map((w) => [w.cutStartMs, w.cutEndMs]);
  expect(times(plans.at(-1)!.transcript)).toEqual(times(heard));

  // Another look keeps them. Another language is heard afresh and leaves them where they are.
  await clear();
  await run({ language: "hinglish", look: "minimal" });
  expect(captions()).toBe(words.join(" "));
  await clear();
  await run({ language: "en", spellings: { sawaal: "Sawal" } });
  expect(transcribe).toHaveBeenCalledTimes(2);
  expect(captions()).toContain("bada Sawal hai.");
  expect((await correctedWords(folder, "hinglish"))!.words[4]!.roman).toBe("kitna");
}, 300_000);

it("says to choose the language when Studio heard one word again and again", () => {
  const detail = `The plan broke 1 craft rule: caption_read_time (Caption "ektinj ektinj ekt" (17 chars) stays on screen 172 ms (wanted at least 810 ms).)`;
  const stuck = [
    "Third.",
    "ek",
    "ektinj",
    "Ektinj",
    "ektinj,",
    "ektinj",
    "ektinj",
    "ektinj",
    "ekt",
  ];
  expect(explainHold(detail, stuck)).toMatch(/^Studio heard one word again and again/);
  // People say a word four times over, and then the caption is the reason.
  expect(explainHold(detail, ["very", "very", "very", "very", "good"])).toMatch(/^The caption/);
  expect(explainHold(detail, ["Ask", "Siddharth", "to", "check", "the", "captions"])).toBe(
    'The caption "ektinj ektinj ekt" would go by too fast to read. Fix the words, or try another look.',
  );
  expect(explainHold("The data look needs a number. Pick --language.", ["no", "no", "no"])).toBe(
    "The data look needs a number. Pick the language you chose.",
  );
});
