import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  applyLookPack,
  COMPONENT_IDS,
  type AspectRatio,
  type ComponentId,
  type LookPackId,
} from "@studio/core";
import { ffmpeg, temporary } from "@studio/media/ffmpeg";
import { busiestFrame } from "./busiest";
import { remotionRenderer } from "./driver/renderer";
import { LOOK_PACKS } from "./looks/registry";
import { sampleInput } from "./samples";
import { loadTokens } from "./tokens";

const SHEETS = {
  "16:9": { width: 480, columns: 4 },
  "9:16": { width: 270, columns: 7 },
} as const;

/** Draw every part in each look and tile them into one sheet per look and shape. */
export async function renderLookSheets(
  looks: readonly LookPackId[],
  outDir: string,
  {
    aspects = ["16:9", "9:16"],
    components = COMPONENT_IDS,
    log = () => {},
  }: {
    aspects?: readonly AspectRatio[];
    components?: readonly ComponentId[];
    log?: (line: string) => void;
  } = {},
): Promise<string[]> {
  return temporary(async (dir) => {
    const renderer = remotionRenderer();
    const files: string[] = [];
    try {
      await renderer.run({ kind: "bundle", directory: join(dir, "bundle") });
      for (const id of looks)
        for (const aspect of aspects) {
          const shape = aspect.replace(":", "x");
          const { width, columns } = SHEETS[aspect];
          const look = applyLookPack(loadTokens("demo"), LOOK_PACKS[id]);
          for (const [i, component] of components.entries()) {
            const input = {
              ...sampleInput({
                components: [component],
                aspect,
                tokens: look.tokens,
                language: "en",
                captionStyle: "phrase_block",
              }),
              texture: look.texture,
            };
            const output = join(dir, `${id}-${shape}-${String(i).padStart(2, "0")}.png`);
            const frame = busiestFrame(input.scenes[0]!, input.fps);
            await renderer.run({ kind: "still", input, index: 0, output, frame });
          }
          await mkdir(join(outDir, id), { recursive: true });
          const sheet = join(outDir, id, `sheet-${shape}.jpg`);
          await ffmpeg([
            "-start_number",
            "0",
            "-i",
            join(dir, `${id}-${shape}-%02d.png`),
            "-vf",
            `scale=${width}:-2,tile=${columns}x${Math.ceil(components.length / columns)}:padding=8:color=gray`,
            "-frames:v",
            "1",
            "-q:v",
            "4",
            sheet,
          ]);
          files.push(sheet);
          log(sheet);
        }
      await renderer.run({ kind: "close" });
      return files;
    } catch (error) {
      renderer.kill();
      throw error;
    }
  });
}
