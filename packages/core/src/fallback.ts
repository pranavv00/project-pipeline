import type { Scene } from "./scene";
import type { Script } from "./script";
import { words } from "./text";

/** More plain scenes than this and the film is held: it would look unfinished. */
export const MAX_FALLBACK_SHARE = 0.1;

/** The same lines as large type, for a scene that could not be drawn well twice. */
export function fallbackScene(scene: Scene, script: Pick<Script, "lines">): Scene {
  const said = script.lines.filter((l) => scene.lineIds.includes(l.id)).map((l) => l.text);
  const highlight = [...new Set(said.flatMap((text) => words(text)))]
    .filter((w) => w.length >= 5 && w.length <= 24)
    .slice(0, 2);
  const { id, lineIds, transition } = scene;
  return { id, lineIds, transition, component: "kinetic_captions", props: { highlight } };
}
