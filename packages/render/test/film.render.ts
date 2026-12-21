import { it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { temporary } from "@studio/media/ffmpeg";
import { applyLookPack, COMPONENT_IDS, COMPONENT_PROPS, PARTS } from "@studio/core";
import { remotionRenderer } from "../src/driver/renderer";
import { sampleInput, loadTokens } from "../src";
import { engraving } from "../src/looks/packs/engraving";
import { sceneTextMetrics } from "../src/remotion/text-metrics";
import { COMPONENTS } from "../src/remotion/components";

it.each(COMPONENT_IDS)("registers schema, manifest and view for %s", (id) => {
  expect(COMPONENT_PROPS[id]).toBeDefined();
  expect(PARTS[id].id).toBe(id);
  expect(PARTS[id].note.length).toBeGreaterThan(0);
  expect(COMPONENTS[id].View).toBeTypeOf("function");
});
it("draws measured film parts in both aspects and repeats a seed exactly", async () => {
  await temporary(async (dir) => {
    const renderer = remotionRenderer();
    try {
      await renderer.run({ kind: "bundle", directory: join(dir, "bundle") });
      for (const aspect of ["16:9", "9:16"] as const) {
        const look = applyLookPack(loadTokens("demo"), engraving);
        const input = {
          ...sampleInput({
            components: ["chapter_title", "name_card", "typewriter_page"],
            aspect,
            tokens: look.tokens,
            language: "en",
            captionStyle: "phrase_block",
          }),
        };
        expect(sceneTextMetrics(input).flatMap((s) => s.blocks.filter((b) => b.overflow))).toEqual(
          [],
        );
        for (const index of input.scenes.keys()) {
          const still = async (seed: number, tag: string) => {
            input.scenes[index]!.seed = seed;
            const output = join(dir, aspect.replace(":", "x") + "-" + index + tag + ".png");
            await renderer.run({ kind: "still", input, index, output, frame: 75 });
            return readFile(output);
          };
          const original = await still(7, "a");
          expect(original.equals(await still(7, "b"))).toBe(true);
          expect(original.equals(await still(8, "c"))).toBe(false);
        }
        const textured = { ...input, texture: look.texture };
        const output = join(dir, aspect.replace(":", "x") + "-paper.png");
        await renderer.run({ kind: "still", input: textured, index: 0, output, frame: 75 });
        expect(
          (await readFile(output)).equals(
            await readFile(join(dir, aspect.replace(":", "x") + "-0c.png")),
          ),
        ).toBe(false);
      }
      await renderer.run({ kind: "close" });
    } catch (e) {
      renderer.kill();
      throw e;
    }
  });
});
