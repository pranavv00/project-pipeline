import { existsSync } from "node:fs";
import { join } from "node:path";
import { Language, LookId } from "@studio/core";
import { z } from "zod";
import { WORDS_FOLDER, wordsState } from "@studio/workflows/clip-words";
import { directories, EditError, editStore, type Edit } from "./edits";
import { missingTools, setup, speechModel, startDownload, stopDownload } from "./speech";
import { openWords, typedWords } from "./words";

export interface Asked {
  /** null lets Studio choose from what is said. */
  look: LookId | null;
  language: Language;
  /** The look Studio chose before a word was corrected, to stay in while the words suit it. */
  keep?: LookId;
}
const Done = z.object({
  made: LookId,
  durationMs: z.number(),
  removedMs: z.number(),
  sensitive: z.array(z.string()),
  /** Tells the words it was made with from later corrections. */
  words: z.string().optional(),
});
type Done = z.infer<typeof Done>;
export type Clip = Edit<Asked, Done>;

export const clips = editStore<Asked, Done>({
  noun: "clip",
  job: "packages/workflows/src/footage/job.ts",
  needs: "packages/render/src/reel/composition.tsx",
  home: () => directories().clipDir,
  env: () => ({ WHISPER_MODEL: speechModel() }),
  asked: ({ look = null, language = "hinglish", keep }) => {
    const chosen = {
      look: LookId.nullable().safeParse(look),
      language: Language.safeParse(language),
      keep: LookId.optional().safeParse(keep),
    };
    if (!chosen.look.success || !chosen.language.success || !chosen.keep.success)
      throw new EditError("Studio does not know that look or language.");
    return { look: chosen.look.data, language: chosen.language.data, keep: chosen.keep.data };
  },
  missing: () =>
    speechModel() && !missingTools().length
      ? null
      : "The clip editor is not set up on this computer yet. Open Your clip to finish that.",
  done: Done,
  remakes: true,
  keeps: [WORDS_FOLDER],
});

/** Whether the words of this clip were kept. Clips edited before Studio kept them have none. */
export const hasWords = ({ id, language }: Clip) =>
  existsSync(join(clips.folderOf(id), WORDS_FOLDER, language + ".json"));

/** Whether words were corrected and the film was not made again with them. */
export const isStale = async (clip: Clip) =>
  clip.state === "done" &&
  (await wordsState(clips.folderOf(clip.id), clip.language, clip.words)).stale;

type Context = { params: Promise<{ id: string }> };
const wordsOf = ({ id, language }: Clip) => ({
  folder: clips.folderOf(id),
  language,
  missing:
    "This clip was edited before Studio kept its words. Edit it once more, then fix them here.",
});

export const words = {
  /** The words of a clip as readable lines, with the corrections made so far. */
  GET: (request: Request, { params }: Context) =>
    clips.answer(request, async () =>
      Response.json(await openWords(wordsOf(await clips.read((await params).id)))),
    ),
  /** Keep the words that changed, by their place, and make the film again with them. */
  POST: (request: Request, { params }: Context) =>
    clips.answer(request, async () => {
      const keep = await typedWords(request);
      const clip = await clips.read((await params).id);
      const choices = {
        look: clip.look,
        language: clip.language,
        keep: clip.state === "done" ? clip.made : clip.keep,
      };
      await clips.again(clip.id, choices, () => keep(wordsOf(clip)));
      return new Response(null, { status: 204 });
    }),
};

/** What the editor needs on this computer, and the one download it can do for itself. */
export const speechSetup = {
  GET: (request: Request) =>
    clips.answer(request, async () => Response.json(await setup()), clips.barred),
  POST: (request: Request) =>
    clips.answer(
      request,
      async () => {
        startDownload();
        return Response.json(await setup());
      },
      clips.barred,
    ),
  DELETE: (request: Request) =>
    clips.answer(
      request,
      async () => {
        await stopDownload();
        return Response.json(await setup());
      },
      clips.barred,
    ),
};
