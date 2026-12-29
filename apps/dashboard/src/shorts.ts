import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Language, LookId, type ShortsProgress } from "@studio/core";
import { directories, EditError, editStore, root, type Edit } from "./edits";
import { sendFilm } from "./range";

/** The most shorts and the longest ones a run may be asked for. The job checks the same. */
const COUNTS = [3, 5, 10];
const LENGTHS = [30, 60, 90];

export interface Asked {
  /** null gives each short the look its own words ask for. */
  look: LookId | null;
  language: Language;
  count: number;
  lengthSec: number;
}
/** A long recording, and every short made from it so far. */
export type Recording = Edit<Asked, object> & { progress: ShortsProgress | null };

const MODEL = "ggml-large-v3-turbo.bin";
const speechModel = () =>
  [
    process.env.WHISPER_MODEL,
    join(homedir(), ".cache/whisper.cpp", MODEL),
    join(root(), ".studio/models", MODEL),
  ].find((file) => file && existsSync(file));

/** What a run makes. It outlives the run, so a stopped one carries on and keeps its shorts. */
const MADE = "shorts";

const store = editStore<Asked, object>({
  noun: "shorts",
  job: "packages/workflows/src/shorts/job.ts",
  needs: "packages/render/src/reel/composition.tsx",
  home: () => directories().shortsDir,
  env: () => ({ WHISPER_MODEL: speechModel() }),
  asked: ({ look = null, language = "hinglish", count = 5, lengthSec = 60 }) => {
    const chosen = {
      look: LookId.nullable().safeParse(look),
      language: Language.safeParse(language),
    };
    if (!chosen.look.success || !chosen.language.success)
      throw new EditError("Studio does not know that look or language.");
    if (!COUNTS.includes(count as number)) throw new EditError("Choose 3, 5 or 10 shorts.");
    if (!LENGTHS.includes(lengthSec as number))
      throw new EditError("Choose a length of 30, 60 or 90 seconds.");
    return {
      look: chosen.look.data,
      language: chosen.language.data,
      count: count as number,
      lengthSec: lengthSec as number,
    };
  },
  missing: () =>
    speechModel()
      ? null
      : `Studio listens with a speech model that is not on this computer yet. Put ${MODEL} in Studio's .studio/models folder.`,
  remakes: true,
  keeps: [MADE],
});

async function progressOf(id: string) {
  const text = await readFile(join(store.folderOf(id), MADE, "progress.json"), "utf8").catch(
    () => null,
  );
  return text === null ? null : (JSON.parse(text) as ShortsProgress);
}

type Context = { params: Promise<{ id: string }> };

export const shorts = {
  unavailable: store.unavailable,
  all: store.all,
  one: {
    ...store.one,
    /** Play or download one finished short, named by ?short=. The others may still be in the making. */
    GET: (request: Request, { params }: Context) =>
      store.answer(request, async () => {
        const { id } = await store.read((await params).id);
        const asked = new URL(request.url).searchParams.get("short");
        const all = (await progressOf(id))?.shorts ?? [];
        // Only a name on the list is ever joined to a path.
        const place = all.findIndex((s) => s.id === asked && s.state === "done");
        if (place < 0) throw new EditError("That short is not ready.", 404);
        const short = all[place]!;
        const file = join(store.folderOf(id), MADE, short.id + ".mp4");
        const title = `${place + 1}. ${short.title.replace(/[\\/:*?"<>|…]/g, "").trim()}.mp4`;
        return sendFilm(request, file, (await stat(file)).size, title);
      }),
  },
  /** Every recording, newest first, with its shorts. */
  async list(): Promise<Recording[]> {
    return Promise.all(
      (await store.list()).map(async (recording) => ({
        ...recording,
        progress: await progressOf(recording.id),
      })),
    );
  },
};
