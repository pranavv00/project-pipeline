// What a run of shorts leaves on disk, and how to read it. The dashboard reads it too, so nothing
// here loads a renderer.
//
//   finished.json, progress.json    which shorts there are, and in what order
//   <id>.json                       one finished short as it stands. It wins over the two above
//   <id>.mp4, <id>/words            its film and its words, or <id>.2.mp4 and <id>.2/words once it
//                                   was made again twice
//   listen-<language>/heard.json    every word of the recording
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Language,
  LookId,
  edgesAround,
  type Quiet,
  type Short,
  type ShortsProgress,
  type TranscriptWord,
} from "@studio/core";
import { z } from "zod";

/**
 * A short's id as a run names it: the moment and the choices of that run. It becomes a file name,
 * so one read from disk is held to it as much as one sent by the screen.
 */
export const ShortId = z
  .string()
  .regex(/^short-\d{1,10}-\d{1,10}-[a-z]+-[a-z]+$/)
  .refine((id) => {
    const [, , , language, look] = id.split("-");
    return (
      Language.safeParse(language).success && (look === "auto" || LookId.safeParse(look).success)
    );
  });

/** One short to make again: with its corrected words, and with other edges if there are any. */
export const Only = z.object({
  short: ShortId,
  /** Its take when this was asked for. A later one on disk means it was made. */
  take: z.int().optional(),
  edges: z.object({ sourceStartMs: z.int(), sourceEndMs: z.int() }).optional(),
});
export type Only = z.infer<typeof Only>;

export interface Heard {
  words: TranscriptWord[];
  /** Every silence long enough to cut in without clipping a word. */
  quiet: Quiet[];
}

/** null when it is missing, or damaged and worth no more than missing. */
export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** A finished short as its record has it. `words` tells the words in its film from later ones. */
export type Made = Extract<Short, { state: "done" }> & { words?: string };

const moment = {
  id: ShortId,
  sourceStartMs: z.number(),
  sourceEndMs: z.number(),
  lengthMs: z.number(),
  title: z.string(),
  score: z.number(),
  reason: z.string(),
};
const MadeShort = z.looseObject({
  ...moment,
  state: z.literal("done"),
  durationMs: z.number(),
  made: z.string(),
  sensitive: z.array(z.string()),
  take: z.int().min(0).optional(),
  problem: z.string().optional(),
  words: z.string().optional(),
}) satisfies z.ZodType<Made>;
const Progress = z.looseObject({
  recordingMs: z.number(),
  heardMs: z.number(),
  shorts: z.array(
    z.discriminatedUnion("state", [
      z.looseObject({ ...moment, state: z.enum(["waiting", "working"]) }),
      MadeShort,
      z.looseObject({ ...moment, state: z.literal("failed"), message: z.string() }),
    ]),
  ),
}) satisfies z.ZodType<ShortsProgress>;

/** What a run wrote that is not what a run writes. The screen shows it as damaged. */
export class DamagedShorts extends Error {
  constructor(file: string) {
    super("Studio's note about these shorts is damaged: " + file);
  }
}

/** null when it is missing. Anything else that does not parse is damaged. */
async function readProgress(file: string) {
  const text = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  });
  if (text === null) return null;
  try {
    return Progress.parse(JSON.parse(text)) as ShortsProgress;
  } catch {
    throw new DamagedShorts(file);
  }
}

type Named = { id: string; take?: number };
/**
 * A short's id is the moment Studio chose and the choices of that run. It stays when the short is
 * corrected or moved, so a later run with the same choices finds it and keeps it.
 */
export const nameOf = ({ id, take }: Named) => (take ? `${id}.${take}` : id);
export const filmOf = (folder: string, short: Named) => join(folder, nameOf(short) + ".mp4");
/** The folder its words are in, as `readHeard` and `keepCorrections` take it. */
export const wordsOf = (folder: string, short: Named) => join(folder, nameOf(short));
export const recordOf = (folder: string, id: string) => join(folder, id + ".json");
export const heardFile = (folder: string, language: Language) =>
  join(folder, "listen-" + language, "heard.json");

/** The language and look a short was asked for in. Without a look, Studio picked it. */
export function choicesOf(id: string) {
  const [, , , language, look] = id.split("-");
  return {
    language: Language.parse(language),
    look: look === "auto" ? undefined : LookId.parse(look),
  };
}

/** The shorts of the last run that made any. They stand until another run does. */
export const FINISHED = "finished.json";

/** The shorts on the list. `running` is true while a run makes new ones in place of earlier ones. */
export async function readShorts(folder: string, running = false): Promise<ShortsProgress | null> {
  const now = await readProgress(join(folder, "progress.json"));
  const before = running ? null : await readProgress(join(folder, FINISHED));
  const about = now ?? before;
  if (!about) return null;
  // The shorts of the run before stay until a run succeeds, so they are still on the list.
  const listed = new Set(now?.shorts.filter((s) => s.state === "done").map((s) => s.id));
  const earlier = before?.shorts.filter((s) => s.state === "done" && !listed.has(s.id)) ?? [];
  const again = new Set(earlier.map((s) => s.id));
  const shorts = [...(now?.shorts.filter((s) => !again.has(s.id)) ?? []), ...earlier];
  return {
    ...about,
    shorts: await Promise.all(
      shorts.map(async (s) => {
        if (s.state !== "done") return s;
        // A record that does not parse is worth no more than none: the list has the short too.
        const record = MadeShort.safeParse(await readJson(recordOf(folder, s.id)));
        return record.success && record.data.id === s.id ? { ...s, ...record.data } : s;
      }),
    ),
  };
}

/** The sentences around a short, or null when what was said is not on disk. */
export async function edgesOf(folder: string, short: Short) {
  const heard = await readJson<Heard>(heardFile(folder, choicesOf(short.id).language));
  const recordingMs = (await readShorts(folder))?.recordingMs;
  return heard && recordingMs ? edgesAround(heard.words, heard.quiet, recordingMs, short) : null;
}
