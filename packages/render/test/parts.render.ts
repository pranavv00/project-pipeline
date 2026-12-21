import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  applyLookPack,
  COMPONENT_PROPS,
  RenderInput,
  type ComponentId,
  type ComponentInput,
  type LookPackId,
} from "@studio/core";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { loadTokens, sampleInput } from "../src";
import { busiestFrame, sampleSceneMs } from "../src/busiest";
import { remotionRenderer } from "../src/driver/renderer";
import { LOOK_PACKS } from "../src/looks/registry";
import { FILM_ENGLISH } from "../src/samples-film";
import { sceneTextMetrics } from "../src/remotion/text-metrics";

/** Set to keep the stills for a look by eye. */
const keep = process.env.PARTS_STILLS_DIR;
const renderer = remotionRenderer();
const ids = Object.keys(FILM_ENGLISH) as (keyof typeof FILM_ENGLISH)[];
/** Each part in one look, the looks taking turns, so every kind of drawing meets a browser. */
const looks = ["engraving", "neural_navy", "crt_green", "studio_clean", "photo_print"] as const;

const cases: { name: string; id: ComponentId; look: LookPackId; props?: unknown }[] = [
  ...ids.map((id, i) => ({ name: id, id, look: looks[i % looks.length]! })),
  {
    name: "board-chess",
    id: "board",
    look: "engraving",
    props: {
      game: "chess",
      title: "Four moves to mate",
      moves: ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"],
      mark: { move: 7, label: "Mate" },
      msPerMove: 400,
    } satisfies ComponentInput["board"],
  },
  {
    name: "board-checkers",
    id: "board",
    look: "photo_print",
    props: {
      game: "checkers",
      title: "A double jump",
      position: "B:W14,23,30,31,K5:B9,1,3,12,K28",
      moves: ["9x27"],
      msPerMove: 700,
    } satisfies ComponentInput["board"],
  },
];

let dir = "";
let done: () => void;
let cleaned: Promise<void>;
beforeAll(async () => {
  await new Promise<void>((ready) => {
    cleaned = temporary(async (made) => {
      dir = made;
      const finished = new Promise<void>((resolve) => (done = resolve));
      ready();
      await finished;
    });
  });
  if (keep) await mkdir(keep, { recursive: true });
  await renderer.run({ kind: "bundle", directory: join(dir, "bundle") });
});
afterAll(async () => {
  await renderer.run({ kind: "close" }).catch(() => renderer.kill());
  done();
  await cleaned;
});

function inputFor({ id, look, props }: (typeof cases)[number], aspect: "16:9" | "9:16") {
  const { tokens, texture } = applyLookPack(loadTokens("demo"), LOOK_PACKS[look]);
  const input = sampleInput({
    components: [id],
    aspect,
    tokens,
    language: "en",
    captionStyle: "phrase_block",
    transitions: false,
  });
  if (props) {
    const endMs = sampleSceneMs(id, props);
    input.scenes[0]!.props = COMPONENT_PROPS[id].parse(props);
    input.scenes[0]!.endMs = input.durationMs = endMs;
  }
  return RenderInput.parse({ ...input, texture });
}

it.each(cases)("draws $name at its busiest frame in both aspects", async (part) => {
  for (const aspect of ["16:9", "9:16"] as const) {
    const input = inputFor(part, aspect);
    expect(sceneTextMetrics(input).flatMap((s) => s.blocks.filter((b) => b.overflow))).toEqual([]);
    const output = join(keep ?? dir, `${part.name}-${aspect.replace(":", "x")}.png`);
    const frame = busiestFrame(input.scenes[0]!, input.fps);
    await renderer.run({ kind: "still", input, index: 0, output, frame });
    const png = await readFile(output);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(
      aspect === "16:9" ? [1920, 1080] : [1080, 1920],
    );
    // A blank or single-colour frame packs into almost nothing.
    expect(png.length).toBeGreaterThan(40_000);
  }
});

it("shows a quoted scene as that scene is drawn, in its own look", async () => {
  const input = inputFor({ name: "quote", id: "flash_montage", look: "engraving" }, "16:9");
  const { flashes, firstMs, staticMs } = COMPONENT_PROPS.flash_montage.parse(
    input.scenes[0]!.props,
  );
  const quoted = input.quoted!.find((q) => q.scene.id === flashes[0]!.sceneId)!;
  const shown = join(keep ?? dir, "shown.png");
  // The end of the first flash, when its picture has settled.
  const frame = Math.floor(((staticMs + firstMs) * input.fps) / 1000) - 3;
  await renderer.run({ kind: "still", input, index: 0, output: shown, frame });
  const own = RenderInput.parse({
    ...input,
    scenes: [quoted.scene],
    durationMs: quoted.scene.endMs,
    lines: quoted.lines,
    tokens: quoted.tokens,
    texture: quoted.texture,
    quoted: undefined,
  });
  const alone = join(keep ?? dir, "alone.png");
  await renderer.run({
    kind: "still",
    input: own,
    index: 0,
    output: alone,
    frame: flashes[0]!.frame,
  });
  // Shrunk so grain and the slow push in do not count: the two frames show the same picture.
  const small = async (file: string) => {
    const raw = `${file}.raw`;
    await ffmpeg(["-i", file, "-vf", "scale=32:18:flags=area,format=gray", "-f", "rawvideo", raw]);
    return readFile(raw);
  };
  const [a, b] = [await small(shown), await small(alone)];
  // The upper half: captions and the year stamp are the montage's own.
  const cells = [...a.subarray(0, 32 * 9)].map((v, i) => Math.abs(v - b[i]!));
  expect(cells.reduce((sum, v) => sum + v, 0) / cells.length).toBeLessThan(12);
});

it("refuses a montage whose scene is missing", async () => {
  const input = {
    ...inputFor({ name: "missing", id: "flash_montage", look: "engraving" }, "16:9"),
    quoted: [],
  };
  const frame = busiestFrame(input.scenes[0]!, input.fps);
  await expect(
    renderer.run({ kind: "still", input, index: 0, output: join(dir, "missing.png"), frame }),
  ).rejects.toThrow("S9");
});
