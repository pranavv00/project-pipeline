import {
  COMPONENT_PROPS,
  PARTS,
  type ComponentId,
  type ComponentProps,
  type PartManifest,
  type TimedScene,
} from "@studio/core";

/** The frame of a scene with the most on it, counted from the scene's start. */
export function busiestFrame(scene: TimedScene, fps: number): number {
  return busiest(scene.component, scene, fps);
}
function busiest<K extends ComponentId>(id: K, scene: TimedScene, fps: number) {
  const part: PartManifest<K> = PARTS[id];
  const props = COMPONENT_PROPS[id].parse(scene.props) as ComponentProps[K];
  const at = part.busiestAt(props, scene.endMs - scene.startMs, scene.actions ?? []);
  return Math.max(0, Math.round((at * fps) / 1000));
}

/** How long a part needs for what its props ask, and never under three seconds. */
export function sampleSceneMs<K extends ComponentId>(id: K, input: unknown): number {
  const part: PartManifest<K> = PARTS[id];
  const props = COMPONENT_PROPS[id].parse(input) as ComponentProps[K];
  return Math.max(3000, Math.ceil((part.needsMs?.(props, []) ?? 0) / 100) * 100);
}
