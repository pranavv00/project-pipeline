import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, parse, resolve } from "node:path";
import { Language, type LookId, type Short } from "@studio/core";
import { IMPLEMENTED_REEL_LOOKS } from "@studio/workflows";
import { filmOf, makeShorts, type ShortsOptions } from "@studio/workflows/shorts";
import type { Command, CommandContext } from "../command";

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
/** Where an unfinished run keeps its place, inside the folder the shorts go to. */
const WORKING = ".unfinished";

export const shortsCommand: Command = {
  name: "shorts",
  usage:
    "shorts <file> --own [--count <1-10>] [--length <20-90>] [--language hinglish|hi|en] [--look <name>] [--out <folder>]",
  summary: "Turn one long recording of yourself into several finished vertical shorts, best first.",
  options: {
    own: { type: "boolean" },
    count: { type: "string" },
    length: { type: "string" },
    language: { type: "string" },
    look: { type: "string" },
    out: { type: "string" },
  },
  run: (ctx) => shorts(ctx),
};

function whole(value: unknown, usual: number, least: number, most: number) {
  if (value === undefined) return usual;
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return n >= least && n <= most ? n : null;
}

const nameOf = (short: Short, place: number) => {
  const words = short.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return `${place}-${words.slice(0, 6).join("-").slice(0, 60)}.mp4`;
};

/** Run shorts with an injectable listener and renderer for tests. */
export async function shorts(
  { values, args, out, fail }: CommandContext,
  options: ShortsOptions = {},
): Promise<number> {
  const [file, ...rest] = args;
  if (!file || rest.length) return fail("shorts needs one recording: shorts <file> --own");
  if (!values.own)
    return fail(
      "shorts needs --own: your declaration that you recorded this or own every right in it.",
    );
  if (/^[a-z][a-z0-9+.-]*:/i.test(file) || file.startsWith("//"))
    return fail("shorts takes a file on this machine, not a URL.");
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return fail("No file at " + file);
  const count = whole(values.count, 5, 1, 10);
  if (count === null) return fail("--count must be a whole number from 1 to 10");
  const lengthSec = whole(values.length, 60, 20, 90);
  if (lengthSec === null) return fail("--length must be whole seconds from 20 to 90");
  const language = Language.safeParse(values.language ?? "hinglish");
  if (!language.success) return fail("--language must be hinglish, hi or en");
  const { look } = values;
  if (look !== undefined && !(IMPLEMENTED_REEL_LOOKS as readonly unknown[]).includes(look))
    return fail(`--look must be one of ${IMPLEMENTED_REEL_LOOKS.join(", ")}.`);

  const folder = resolve(
    typeof values.out === "string" && values.out
      ? values.out
      : join(dirname(file), parse(file).name + "-shorts"),
  );
  const working = join(folder, WORKING);
  const mark = join(working, "recording.json");
  const recording = JSON.stringify([basename(file), info.size, info.mtimeMs]);
  // Only an unfinished run of this same recording may be carried on with.
  const begun = await readFile(mark, "utf8").catch(() => null);
  if (begun === null && (await readdir(folder).catch(() => [])).length)
    return fail(`${folder} already has files in it. Choose another --out.`);
  if (begun !== null && begun !== recording)
    return fail(`${folder} holds an unfinished run of another recording. Choose another --out.`);

  try {
    await mkdir(working, { recursive: true });
    await writeFile(mark, recording);
    if (begun) out("Carrying on from the last run.");
    const said = new Set<string>();
    let heard = -1;
    const made = await makeShorts(
      file,
      working,
      { count, lengthSec, language: language.data, ...(look && { look: look as LookId }) },
      {
        async onChange(now) {
          const share = Math.floor((now.heardMs / now.recordingMs) * 100);
          if (!now.shorts.length && share !== heard) {
            heard = share;
            out(`Listening: ${share}% of ${clock(now.recordingMs)}`);
          }
          for (const [i, short] of now.shorts.entries()) {
            const news = short.id + short.state;
            if (short.state === "waiting" || said.has(news)) continue;
            said.add(news);
            const place = `${i + 1} of ${now.shorts.length}`;
            const where = `${clock(short.sourceStartMs)} to ${clock(short.sourceEndMs)}`;
            if (short.state === "working") out(`Making ${place}: ${short.title}`);
            else if (short.state === "failed") out(`Failed ${place}: ${short.message}`);
            else {
              const film = join(folder, nameOf(short, i + 1));
              await copyFile(filmOf(working, short.id), film);
              out(`Done ${place}: ${short.title}`);
              out(
                `  ${where} in the recording, ${clock(short.durationMs)} long, ${short.made} look`,
              );
              out(`  ${short.reason}`);
              if (short.sensitive.length)
                out(
                  `  Touches on ${short.sensitive.join(", ").replaceAll("_", " ")}. Watch it first.`,
                );
              out(`  ${film}`);
            }
          }
        },
      },
      options,
    );
    const failed = made.shorts.filter((s) => s.state === "failed").length;
    if (made.shorts.length < count)
      out(`Found ${made.shorts.length} moments that stand on their own, not ${count}.`);
    if (failed) {
      out(`${failed} failed. Run the same command again to try only those.`);
      return 1;
    }
    await rm(working, { recursive: true, force: true });
    return 0;
  } catch (error) {
    if (error instanceof Error && "cmd" in error)
      return fail("Studio could not read this recording to the end. The file may be damaged.");
    return fail((error as Error).message);
  }
}
