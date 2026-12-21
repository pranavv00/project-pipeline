import type { z } from "zod";
import type { ComponentId } from "../components";
import type { Manifest } from "./shared";
export type { PartKind } from "./shared";
export { FLOW_ICONS, type FlowIcon } from "./flow_chain";
export { typingSteps } from "./typewriter_page";
export { YearRange } from "./chapter_title";
import * as headline_card from "./headline_card";
import * as kinetic_captions from "./kinetic_captions";
import * as lower_third from "./lower_third";
import * as stat_callout from "./stat_callout";
import * as bar_chart from "./bar_chart";
import * as line_chart from "./line_chart";
import * as comparison from "./comparison";
import * as bullet_list from "./bullet_list";
import * as quote_card from "./quote_card";
import * as code_block from "./code_block";
import * as device_mockup from "./device_mockup";
import * as timeline from "./timeline";
import * as map_callout from "./map_callout";
import * as source_card from "./source_card";
import * as end_card from "./end_card";
import * as flow_chain from "./flow_chain";
import * as worked_math from "./worked_math";
import * as verdict_stamp from "./verdict_stamp";
import * as document_highlight from "./document_highlight";
import * as chapter_title from "./chapter_title";
import * as name_card from "./name_card";
import * as typewriter_page from "./typewriter_page";
const definitions = {
  headline_card,
  kinetic_captions,
  lower_third,
  stat_callout,
  bar_chart,
  line_chart,
  comparison,
  bullet_list,
  quote_card,
  code_block,
  device_mockup,
  timeline,
  map_callout,
  source_card,
  end_card,
  flow_chain,
  worked_math,
  verdict_stamp,
  document_highlight,
  chapter_title,
  name_card,
  typewriter_page,
} satisfies { [K in ComponentId]: { schema: z.ZodType; manifest: { id: K } } };

type Schemas = { [K in ComponentId]: (typeof definitions)[K]["schema"] };
export const COMPONENT_PROPS = Object.fromEntries(
  Object.entries(definitions).map(([id, d]) => [id, d.schema]),
) as Schemas;
export type ComponentProps = { [K in ComponentId]: z.infer<Schemas[K]> };
export type ComponentInput = { [K in ComponentId]: z.input<Schemas[K]> };
export type PartManifest<K extends ComponentId> = Manifest<K, ComponentProps[K]>;
export const PARTS = Object.fromEntries(
  Object.entries(definitions).map(([id, d]) => [id, d.manifest]),
) as { [K in ComponentId]: PartManifest<K> };
