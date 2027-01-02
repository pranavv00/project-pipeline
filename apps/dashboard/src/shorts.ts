import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  Language,
  LookId,
  SHORT_MAX_MS,
  SHORT_MIN_MS,
  moveShort,
  type Edges,
  type Short,
  type ShortsProgress,
} from "@studio/core";
import { WORDS_FOLDER, wordsState, type WordsState } from "@studio/workflows/clip-words";
import { z } from "zod";
import {
  DamagedShorts,
  Only,
  choicesOf,
  edgesOf,
  filmOf,
  readShorts,
  wordsOf,
  type Made,
} from "@studio/workflows/shorts-kept";
import { DAMAGED, directories, EditError, editStore, type Edit } from "./edits";
import { sendFilm } from "./range";
import { missingTools, speechModel } from "./speech";
import { openWords, typedWords } from "./words";

/** The most shorts and the longest ones a run may be asked for. The job checks the same. */
const COUNTS = [3, 5, 10];
const LENGTHS = [30, 60, 90];

export interface Asked {
  /** null gives each short the look its own words ask for. */
  look: LookId | null;
  language: Language;
  count: number;
  lengthSec: number;
  /** The one short the last job made again. Without it, the job was for all of them. */
  only?: Only;
}
/** A long recording, and every short made from it so far. */
export type Recording = Edit<Asked, object> & {
  progress: ShortsProgress | null;
  /** The words of each short, by its id. A short whose words were not kept is not here. */
  words: Record<string, WordsState>;
};

/** What a run makes. It outlives the run, so a stopped one carries on and keeps its shorts. */
const MADE = "shorts";

const store = editStore<Asked, object>({
  noun: "shorts",
  job: "packages/workflows/src/shorts/job.ts",
  needs: "packages/render/src/reel/composition.tsx",
  home: () => directories().shortsDir,
  // The names Studio remembers are beside the clips of Your clip.
  env: () => ({ WHISPER_MODEL: speechModel(), STUDIO_CLIP_DIR: directories().clipDir }),
  asked: ({ look = null, language = "hinglish", count = 5, lengthSec = 60, only }) => {
    const chosen = {
      look: LookId.nullable().safeParse(look),
      language: Language.safeParse(language),
      only: Only.optional().safeParse(only),
    };
    if (!chosen.look.success || !chosen.language.success)
      throw new EditError("Studio does not know that look or language.");
    if (!chosen.only.success) throw gone();
    if (!COUNTS.includes(count as number)) throw new EditError("Choose 3, 5 or 10 shorts.");
    if (!LENGTHS.includes(lengthSec as number))
      throw new EditError("Choose a length of 30, 60 or 90 seconds.");
    return {
      look: chosen.look.data,
      language: chosen.language.data,
      count: count as number,
      lengthSec: lengthSec as number,
      only: chosen.only.data,
    };
  },
  missing: () =>
    speechModel() && !missingTools().length
      ? null
      : "Shorts are not set up on this computer yet. Open Shorts to finish that.",
  // Each short says how it was made, in its own record.
  done: z.object({}),
  remakes: true,
  keeps: [MADE],
});

const gone = () => new EditError("That short is not on the list.", 404);
const madeIn = (id: string) => join(store.folderOf(id), MADE);

/** Earlier shorts are off the list only while a whole run makes others in their place. */
const progressOf = ({ id, state, only }: Edit<Asked, object>) =>
  readShorts(madeIn(id), state === "working" && !only);

/** One recording for the screen. A short that could not be made again is that short's problem. */
async function shown(recording: Edit<Asked, object>): Promise<Recording> {
  let progress: ShortsProgress | null;
  try {
    progress = await progressOf(recording);
  } catch (e) {
    if (!(e instanceof DamagedShorts)) throw e;
    return { ...recording, state: "failed", message: DAMAGED, progress: null, words: {} };
  }
  const all = progress?.shorts ?? [];
  const words: Recording["words"] = {};
  for (const short of all)
    if (hasWords(recording.id, short)) {
      const { folder, language } = wordsIn(recording.id, short);
      words[short.id] = await wordsState(folder, language, short.words);
    }
  const { only } = recording;
  const again = all.find((s) => s.id === only?.short);
  if (recording.state !== "failed" || again?.state !== "done")
    return { ...recording, progress, words };
  // Stopped after its record was written, the new film is already here.
  if (only?.take === undefined || (again.take ?? 0) === only.take)
    again.problem = recording.message;
  return { ...recording, state: "done", progress, words };
}

const hasWords = (id: string, short: Short): short is Made =>
  short.state === "done" && existsSync(join(wordsOf(madeIn(id), short), WORDS_FOLDER));
const wordsIn = (id: string, short: Made) => ({
  folder: wordsOf(madeIn(id), short),
  language: choicesOf(short.id).language,
  missing: "This short was made before Studio kept its words. Make it again, then fix them here.",
});

type Context = { params: Promise<{ id: string }> };

/** The finished short named by ?short=, and its place. Only a name on the list is joined to a path. */
async function named(request: Request, { params }: Context) {
  const recording = await store.read((await params).id);
  const asked = new URL(request.url).searchParams.get("short");
  const all =
    (
      await progressOf(recording).catch((e: unknown) => {
        if (e instanceof DamagedShorts) return null;
        throw e;
      })
    )?.shorts ?? [];
  const place = all.findIndex((s) => s.id === asked && s.state === "done");
  if (place < 0) throw new EditError("That short is not ready.", 404);
  return { recording, place, short: all[place] as Made };
}

/** Make one short again. Its recording keeps the choices of its last whole run. */
async function remake(
  { id, look, language, count, lengthSec }: Edit<Asked, object>,
  { id: short, take = 0 }: Made,
  { edges, before }: Pick<Only, "edges"> & { before?: () => Promise<void> } = {},
) {
  const only: Only = { short, take, edges };
  await store.again(id, { look, language, count, lengthSec, only }, before);
  return new Response(null, { status: 204 });
}

export const words = {
  GET: (request: Request, context: Context) =>
    store.answer(request, async () => {
      const { recording, short } = await named(request, context);
      return Response.json(await openWords(wordsIn(recording.id, short)));
    }),
  /** Keep the words that changed, by their place, and make this short again with them. */
  POST: (request: Request, context: Context) =>
    store.answer(request, async () => {
      const keep = await typedWords(request);
      const { recording, short } = await named(request, context);
      const take = new URL(request.url).searchParams.get("take");
      const before = async () => {
        // Moved meanwhile, it can have as many words as before and still be other words.
        const { short: now } = await named(request, context);
        if (Number(take) !== (now.take ?? 0))
          throw new EditError("This short was made again meanwhile. Open its words again.", 409);
        await keep(wordsIn(recording.id, now));
      };
      return remake(recording, short, { before });
    }),
};

/** The sentences a short can start and end on, and how short and long it may be. */
export type Sentences = Edges & { leastMs: number; mostMs: number };

export const edges = {
  GET: (request: Request, context: Context) =>
    store.answer(request, async () => {
      const { recording, short } = await named(request, context);
      const near = await edgesOf(madeIn(recording.id), short);
      if (!near) throw noEdges();
      return Response.json({
        ...near,
        leastMs: SHORT_MIN_MS,
        mostMs: SHORT_MAX_MS,
      } satisfies Sentences);
    }),
  /** Make a short again with other edges, or just again when none are sent. */
  POST: (request: Request, context: Context) =>
    store.answer(request, async () => {
      const given: unknown = await request.json().catch(() => null);
      const { recording, short } = await named(request, context);
      if (!given) return remake(recording, short);
      const only = Only.safeParse({ short: short.id, edges: given });
      if (!only.success) throw new EditError("Send where the short starts and ends.");
      const near = await edgesOf(madeIn(recording.id), short);
      if (!near) throw noEdges();
      if (!moveShort(short, near, only.data.edges!))
        throw new EditError(
          "A short starts and ends on a whole sentence, and runs 5 to 90 seconds.",
        );
      return remake(recording, short, only.data);
    }),
};
const noEdges = () =>
  new EditError("Studio did not keep what was said around this short, so it cannot be moved.", 409);

export const shorts = {
  barred: store.barred,
  unavailable: store.unavailable,
  all: store.all,
  one: {
    ...store.one,
    /** Play or download one finished short, named by ?short=. The others may still be in the making. */
    GET: (request: Request, context: Context) =>
      store.answer(request, async () => {
        const { recording, short, place } = await named(request, context);
        const file = filmOf(madeIn(recording.id), short);
        const title = `${place + 1}. ${short.title.replace(/[\\/:*?"<>|…]/g, "").trim()}.mp4`;
        return sendFilm(request, file, (await stat(file)).size, title);
      }),
  },
  /** Every recording, newest first, with its shorts. */
  async list(): Promise<Recording[]> {
    return Promise.all((await store.list()).map(shown));
  },
};
