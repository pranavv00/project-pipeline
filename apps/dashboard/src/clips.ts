import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Language, LookId } from "@studio/core";
import {
  SPELLINGS_FILE,
  WORDS_FOLDER,
  correctedWords,
  keepCorrections,
  learnSpellings,
  readHeard,
  wordLines,
  type WordLine,
} from "@studio/workflows/clip-words";
import { directories, EditError, editStore, type Edit } from "./edits";
import { missingTools, setup, speechModel, startDownload, stopDownload } from "./speech";

export interface Asked {
  /** null lets Studio choose from what is said. */
  look: LookId | null;
  language: Language;
  /** The look Studio chose before a word was corrected, to stay in while the words suit it. */
  keep?: LookId;
}
interface Done {
  made: LookId;
  durationMs: number;
  removedMs: number;
  sensitive: string[];
}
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
  remakes: true,
  keeps: [WORDS_FOLDER],
});

/** Whether the words of this clip were kept. Clips edited before Studio kept them have none. */
export const hasWords = ({ id, language }: Clip) =>
  existsSync(join(clips.folderOf(id), WORDS_FOLDER, language + ".json"));

export interface Words {
  language: Language;
  lines: WordLine[];
}
type Context = { params: Promise<{ id: string }> };
const noWords = () =>
  new EditError(
    "This clip was edited before Studio kept its words. Edit it once more, then fix them here.",
    409,
  );

export const words = {
  /** The words of a clip as readable lines, with the corrections made so far. */
  GET: (request: Request, { params }: Context) =>
    clips.answer(request, async () => {
      const { id, language } = await clips.read((await params).id);
      const folder = clips.folderOf(id);
      const [heard, shown] = [
        await readHeard(folder, language),
        await correctedWords(folder, language),
      ];
      if (!heard || !shown) throw noWords();
      return Response.json({
        language,
        lines: wordLines(heard.transcript, shown),
      } satisfies Words);
    }),
  /** Keep the text of every word, in order, and make the film again with it. */
  POST: (request: Request, { params }: Context) =>
    clips.answer(request, async () => {
      const given = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      const { language, words, remember = [] } = given;
      if (!Array.isArray(words) || !words.every((w) => typeof w === "string" && w.length <= 100))
        throw new EditError("Send the text of every word.");
      if (!Array.isArray(remember) || !remember.every((i) => Number.isInteger(i)))
        throw new EditError("Send which words to remember by their place.");
      const clip = await clips.read((await params).id);
      const { id, look } = clip;
      const folder = clips.folderOf(id);
      const choices = {
        look,
        language: clip.language,
        keep: clip.state === "done" ? clip.made : clip.keep,
      };
      await clips.again(id, choices, async () => {
        const heard = await readHeard(folder, clip.language);
        if (!heard) throw noWords();
        if (language !== clip.language || words.length !== heard.transcript.words.length)
          throw new EditError("This clip was edited again meanwhile. Open its words again.", 409);
        await keepCorrections(folder, clip.language, words as string[]).catch(() => {
          throw new EditError("Each word needs its own text, without a space in it.");
        });
        await learnSpellings(
          join(dirname(folder), SPELLINGS_FILE),
          heard.transcript,
          words as string[],
          remember as number[],
        );
      });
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
