import { mkdir, stat } from "node:fs/promises";
import { dirname, extname, join, parse, resolve } from "node:path";
import { editPodcast } from "@studio/media/podcast";
import type { Command } from "../command";

const clock = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export const podcastCommand: Command = {
  name: "podcast",
  usage: "podcast --clip <file> --own [--out <file.mp4>]",
  summary: "Cut one wide recording of two people so the picture shows whoever is talking.",
  options: { clip: { type: "string" }, own: { type: "boolean" }, out: { type: "string" } },
  async run({ values, out, fail }) {
    const { clip } = values;
    if (typeof clip !== "string" || !clip) return fail("podcast needs --clip <file>");
    if (!values.own)
      return fail(
        "podcast needs --own: your declaration that you recorded this or own every right in it.",
      );
    if (/^[a-z][a-z0-9+.-]*:/i.test(clip) || clip.startsWith("//"))
      return fail("podcast takes a file on this machine, not a URL.");
    const info = await stat(clip).catch(() => null);
    if (!info?.isFile()) return fail("No file at " + clip);
    const output = resolve(
      typeof values.out === "string" && values.out
        ? values.out
        : join(dirname(clip), `${parse(clip).name}-edit.mp4`),
    );
    if (extname(output) !== ".mp4") return fail("--out must end in .mp4");
    if (await stat(output).catch(() => null))
      return fail(`${output} already exists. Choose another --out.`);
    await mkdir(dirname(output), { recursive: true });

    let edit;
    try {
      edit = await editPodcast(clip, output, { onStage: out });
    } catch (error) {
      return fail((error as Error).message);
    }
    out(`${edit.shots.length} shots over ${clock(edit.durationMs)}`);
    const [left, right] = edit.talkMs as [number, number];
    out(`Talking time: left ${clock(left)}, right ${clock(right)}`);
    out(output);
    return 0;
  },
};
