import { z } from "zod";

/**
 * The motion-graphics components a scene may use. A style lists the subset its
 * videos draw from, and the scene planner picks from that list only.
 *
 * The props schema for each id lives in parts/, and the React
 * implementation lives in `@studio/render`.
 */
export const COMPONENT_IDS = [
  "headline_card",
  "kinetic_captions",
  "lower_third",
  "stat_callout",
  "bar_chart",
  "line_chart",
  "comparison",
  "bullet_list",
  "quote_card",
  "code_block",
  "device_mockup",
  "timeline",
  "map_callout",
  "source_card",
  "end_card",
  "flow_chain",
  "worked_math",
  "verdict_stamp",
  "document_highlight",
  "chapter_title",
  "name_card",
  "typewriter_page",
] as const;
export const ComponentId = z.enum(COMPONENT_IDS);
export type ComponentId = z.infer<typeof ComponentId>;
export const SceneTransition = z.enum(["cut", "fade", "slide", "wipe"]);
export type SceneTransition = z.infer<typeof SceneTransition>;
