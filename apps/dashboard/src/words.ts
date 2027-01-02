import { join } from "node:path";
import type { Language } from "@studio/core";
import {
  Changes,
  SPELLINGS_FILE,
  UNFIT,
  correctedWords,
  keepCorrections,
  learnSpellings,
  readHeard,
  wordLines,
  type WordLine,
} from "@studio/workflows/clip-words";
import { directories, EditError } from "./edits";

export interface Words {
  language: Language;
  lines: WordLine[];
}

/** What one film's words are read from. `missing` is said when none were kept there. */
interface Place {
  folder: string;
  language: Language;
  missing: string;
}

/** The words of a film as readable lines, with the corrections made so far. */
export async function openWords({ folder, language, missing }: Place): Promise<Words> {
  const heard = await readHeard(folder, language);
  const shown = await correctedWords(folder, language);
  if (!heard || !shown) throw new EditError(missing, 409);
  return { language, lines: wordLines(heard.transcript, shown) };
}

/** Check what the word editor sent, then answer with the way to keep it once a remake can start. */
export async function typedWords(request: Request) {
  const given = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const { language: sent, count, changes, remember = [] } = given;
  const typed = Changes.safeParse(changes);
  if (!typed.success)
    throw new EditError(
      typed.error.issues.some((i) => i.message === UNFIT)
        ? UNFIT
        : "Send each changed word by its place.",
    );
  if (!Array.isArray(remember) || !remember.every((i) => Number.isInteger(i)))
    throw new EditError("Send which words to remember by their place.");
  return async ({ folder, language, missing }: Place) => {
    const heard = await readHeard(folder, language);
    if (!heard) throw new EditError(missing, 409);
    if (sent !== language || count !== heard.transcript.words.length)
      throw new EditError("This clip was edited again meanwhile. Open its words again.", 409);
    await keepCorrections(folder, language, typed.data).catch(() => {
      throw new EditError("Each word needs its own text, without a space in it.");
    });
    // One list of names for Your clip and Shorts.
    await learnSpellings(
      join(directories().clipDir, SPELLINGS_FILE),
      heard.transcript,
      typed.data,
      remember as number[],
    );
  };
}
