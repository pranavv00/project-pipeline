import type { SceneTextMetrics, TextBlockMetrics } from "@studio/agents";
import { COMPONENT_PROPS, type ComponentId, type RenderInput } from "@studio/core";
import { captionLayout } from "../../../render/src/remotion/caption-layer";
import type { ComponentDef } from "../../../render/src/remotion/component-types";
import { COMPONENTS } from "../../../render/src/remotion/components/index";
import { sceneContext } from "../../../render/src/remotion/scene";
import type { PlacedText } from "../../../render/src/layout/text";

// Ten samples a second catches every caption page and every kinetic page.
const STEP_MS = 100;

/**
 * Every text box the renderer lays out in each scene, from the same pure layout
 * functions the composition draws with, sampled across the scene so paged
 * captions are all seen. No browser is needed.
 */
export function sceneTextMetrics(input: RenderInput): SceneTextMetrics[] {
  return input.scenes.map((scene) => {
    const blocks = new Map<string, TextBlockMetrics>();
    const add = (key: string, placed: PlacedText) => {
      const block = {
        key,
        text: placed.spec.text,
        lines: placed.lines,
        overflow: placed.overflow,
      };
      blocks.set(key + "\u0000" + block.text, block);
    };
    const ctx = sceneContext(input, scene);
    const props = COMPONENT_PROPS[scene.component].parse(scene.props);
    const def = COMPONENTS[scene.component] as unknown as ComponentDef<ComponentId>;
    for (let ms = scene.startMs; ms < scene.endMs; ms += STEP_MS) {
      const frame = Math.floor(((ms - scene.startMs) * input.fps) / 1000);
      for (const [key, placed] of Object.entries(def.layout(props, ctx, frame).texts))
        add(key, placed);
      const caption = captionLayout(input, ms);
      if (caption) add("caption", caption.block);
    }
    return { sceneId: scene.id, props: scene.props, blocks: [...blocks.values()] };
  });
}
