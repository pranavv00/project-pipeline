/** Show a settled scene, away from the entrances and exits at scene boundaries. */
export function sampleFrame(input: {
  fps: number;
  scenes: readonly { startMs: number; endMs: number }[];
}) {
  const scene = input.scenes[0];
  if (!scene) return 0;
  return Math.floor(((scene.startMs + 0.65 * (scene.endMs - scene.startMs)) * input.fps) / 1000);
}
