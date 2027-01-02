import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  CutList,
  EditPlan,
  MIN_WORD_CONFIDENCE,
  Transcript,
  analyseSpeech,
  correctTranscript,
  detectSensitive,
  missingRequirement,
  type Language,
  type LookId,
} from "@studio/core";
import { getLatestArtifact } from "@studio/db";
import { WhisperCppTranscriber, type Transcriber } from "@studio/media";
import { withRetries } from "../local";
import { createRuntime } from "../runtime";
import { createFootageActivities, fileSha256, type FootageOptions } from "./activities";
import { startFootage } from "./local";
import { editFootage } from "./orchestration";
import {
  correctedWords,
  keepHeard,
  readCorrections,
  readHeard,
  withDoubtedWords,
  wordsMark,
  type Spellings,
} from "./words";

export interface QuickEdit {
  /** The look it was made in, chosen by the operator or from what they say. */
  made: LookId;
  durationMs: number;
  removedMs: number;
  /** Subjects to think about before posting it. */
  sensitive: string[];
  /** Tells the words it was made with from later corrections. */
  words?: string;
}

/**
 * Edit one clip the operator filmed and leave the film at `out`: the same cut, words, plan, render
 * and checks as a brand's filmed video, in a studio of its own inside `folder`. It touches no
 * brand, so nothing here can be scheduled or published. `onStep` counts from 0 through reading and
 * cutting, listening, drawing and checking.
 *
 * What was heard stays in the folder's `words`, and the same clip in the same language is never
 * listened to twice. Corrections kept there go into the film. `keep` is a look to stay in while the
 * words still suit it, and `spellings` are names to write right the first time. `startMs` is where
 * the clip starts in a longer recording, so its corrections follow when it is cut elsewhere.
 */
export async function quickEdit(
  file: string,
  folder: string,
  out: string,
  request: {
    look?: LookId;
    language?: Language;
    keep?: LookId;
    spellings?: Spellings;
    startMs?: number;
  },
  onStep: (step: number) => void = () => {},
  options: FootageOptions = {},
): Promise<QuickEdit> {
  const rt = await createRuntime({
    PUBLISH_MODE: "dry_run",
    STUDIO_EMBEDDED_DIR: join(folder, "db"),
    STUDIO_OBJECT_DIR: join(folder, "objects"),
  });
  try {
    const { keep, spellings, startMs, language = "hinglish" } = request;
    let { look } = request;
    if (!look && keep) {
      const said = await correctedWords(folder, language);
      if (said) {
        const words = said.words.filter((w) => w.corrected || w.confidence >= MIN_WORD_CONFIDENCE);
        if (!missingRequirement(analyseSpeech({ ...said, words }), keep)) look = keep;
      }
    }
    const begun = await startFootage(rt, { brandSlug: "demo", file, own: true, look, language });
    if (!begun.ok) throw new Error(begun.refusal.detail);
    const { videoId } = begun;
    const acts = withRetries(
      createFootageActivities(rt, {
        cacheDir: join(folder, "chunks"),
        // A slide or a still webcam can hold for a moment, and the person watches the film anyway.
        maxFrozenSec: 3,
        onStage: (line) => {
          if (line.startsWith("Cut:")) onStep(1);
          else if (line === "Plan check passed") onStep(2);
          else if (line.startsWith("Rendered ")) onStep(3);
        },
        ...options,
        transcriber: remembering(options.transcriber ?? new WhisperCppTranscriber(), file, folder, {
          spellings,
          startMs,
        }),
      }),
    );
    const result = await editFootage(
      {
        ...acts,
        // The hold is there so a person looks before a post goes out. Here nothing goes out, and the
        // person is told instead.
        prepare: (input) => acts.prepare({ ...input, checkSensitive: false }),
      },
      { videoId },
    );
    if (result.state === "needs_human") {
      const heard = (await correctedWords(folder, language))?.words.map((w) => w.roman) ?? [];
      throw new HeldEdit(explainHold(result.detail, heard), result.detail);
    }
    const read = async (kind: "cut_list" | "edit_plan" | "transcript") =>
      (await getLatestArtifact(rt.db, videoId, kind))!.content;
    const cut = CutList.parse(await read("cut_list"));
    const plan = EditPlan.parse(await read("edit_plan"));
    const said = Transcript.parse(await read("transcript"));
    const film = result.files[0]!;
    await rt.store.getToFile(film.storageKey, out);
    return {
      made: plan.look.id,
      durationMs: film.durationMs,
      removedMs: cut.sourceDurationMs - cut.cutDurationMs,
      sensitive: detectSensitive(said.words.map((w) => w.roman).join(" ")),
      words: await wordsMark(folder, language),
    };
  } finally {
    await rt.close();
  }
}

/** A held edit. `message` is for the person who filmed it, `detail` is what the checks said. */
export class HeldEdit extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = "HeldEdit";
  }
}

/**
 * Whisper stuck on one word, which it does when it listens for another language than is spoken.
 * People repeat a word four times ("very very very very"), hardly ever six.
 */
const STUCK = 6;

/**
 * A held edit in words for the person who filmed it. The checks name their rules for a brand's
 * operator. `heard` is what was understood, in order.
 */
export function explainHold(detail: string, heard: readonly string[]) {
  const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  let run = 1;
  for (let i = 1; i < heard.length && run < STUCK; i++)
    run = key(heard[i]!) && key(heard[i]!) === key(heard[i - 1]!) ? run + 1 : 1;
  if (run >= STUCK)
    return "Studio heard one word again and again. That happens when it listens for the wrong language. Choose the language you speak, then try again.";
  const caption = /caption_read_time \(Caption "([^"]*)"/.exec(detail)?.[1];
  if (caption !== undefined)
    return `The caption "${caption}" would go by too fast to read. Fix the words, or try another look.`;
  return detail.replace("--language", "the language you chose");
}

/** Answers from the words kept in `folder` when they are of this recording and this cut. */
function remembering(
  listener: Transcriber,
  file: string,
  folder: string,
  { spellings, startMs }: { spellings?: Spellings; startMs?: number },
): Transcriber {
  return {
    async transcribe(input) {
      const { language } = input;
      const { kept } = input.cutList;
      const sourceSha256 = await fileSha256(file);
      const saved = await readHeard(folder, language);
      const same = saved?.sourceSha256 === sourceSha256 && isDeepStrictEqual(saved.kept, kept);
      const heard = same
        ? saved.transcript
        : withDoubtedWords(await listener.transcribe(input), input.cutList);
      if (!same)
        await keepHeard(
          folder,
          language,
          { sourceSha256, kept, transcript: heard, startMs },
          spellings,
        );
      const fixed = await readCorrections(folder, language);
      return fixed ? correctTranscript(heard, fixed) : heard;
    },
  };
}
