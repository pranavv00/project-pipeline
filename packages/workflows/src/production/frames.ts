import { join } from "node:path";
import type { SceneFrame } from "@studio/agents";
import type { Scene, Script } from "@studio/core";
import type { Delivery } from "@studio/render/driver";
import { checkFrameSize, extractFrames } from "../footage/frames";
import type { Runtime } from "../runtime";

/** Fetch one still per scene for the frame check, with the words spoken over it. */
export async function sceneFrames(
  { store, agents }: Pick<Runtime, "store" | "agents">,
  stills: Delivery["stills"],
  scenes: readonly Scene[],
  script: Script,
  dir: string,
): Promise<SceneFrame[]> {
  const width = checkFrameSize(agents);
  const frames: SceneFrame[] = [];
  for (const { id: sceneId, component, lineIds } of scenes) {
    const still = stills.find((s) => s.sceneId === sceneId);
    if (!still) throw new Error("Missing still for " + sceneId);
    const full = join(dir, sceneId + ".png");
    await store.getToFile(still.storageKey, full);
    const [small] = width ? await extractFrames(full, [{ sceneId, atMs: 0 }], dir, width) : [];
    frames.push({
      path: small?.path ?? full,
      sceneId,
      component,
      text: script.lines
        .filter((l) => lineIds.includes(l.id))
        .map((l) => l.text)
        .join(" "),
    });
  }
  return frames;
}
