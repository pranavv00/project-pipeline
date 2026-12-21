interface Scenes {
  fps: number;
  scenes: readonly { startMs: number; endMs: number }[];
}

/** Show a settled scene, away from the entrances and exits at scene boundaries. */
export function sampleFrame(input: Scenes, index = 0) {
  const scene = input.scenes[index];
  if (!scene) return 0;
  return Math.floor(((scene.startMs + 0.65 * (scene.endMs - scene.startMs)) * input.fps) / 1000);
}

/**
 * The scene a style's poster shows. Many styles open on the same headline, so each takes its
 * first scene that no poster before it used, and the gallery shows what sets them apart.
 */
export function posterScene(scenes: readonly { component: string }[], used: Set<string>) {
  const found = scenes.findIndex((s) => !used.has(s.component));
  const index = Math.max(0, found);
  if (scenes[index]) used.add(scenes[index].component);
  return index;
}
