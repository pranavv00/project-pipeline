import type { RenderInput } from "@studio/core";

/** One text box exactly as the renderer laid it out: the text it was given and the lines it drew. */
export interface TextBlockMetrics {
  /** Which box, such as "headline" or "caption". */
  key: string;
  text: string;
  lines: readonly string[];
  /** The renderer could not fit the text even at its smallest size. */
  overflow: boolean;
}

/** What the renderer drew as text in one scene, from its props and the captions over it. */
export interface SceneTextMetrics {
  sceneId: string;
  props: Record<string, unknown>;
  blocks: readonly TextBlockMetrics[];
}

// Keep the Remotion/JSX dependency graph inside the render project, just like
// the render worker. Node consumers only need the plain layout measurements.
const layoutModule = "./remotion/text-metrics.ts";

/** Measure the text drawn by each scene without launching a browser. */
export async function sceneTextMetrics(input: RenderInput): Promise<SceneTextMetrics[]> {
  const layout = (await import(layoutModule)) as {
    sceneTextMetrics(input: RenderInput): SceneTextMetrics[];
  };
  return layout.sceneTextMetrics(input);
}
