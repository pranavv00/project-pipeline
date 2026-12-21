import type { z } from "zod";
import type { ComponentId } from "../components";
import type { Manifest } from "./shared";
export type { PartKind } from "./shared";
export { FLOW_ICONS, type FlowIcon } from "./flow_chain";
export { typingSteps } from "./typewriter_page";
export { YearRange } from "./chapter_title";
export { portraitTimes } from "./portrait_initials";
export { PRESS_LANDS_MS, pencilAt } from "./press_clipping";
export { rewindSpan } from "./year_rewind";
export { rollSpan } from "./odometer";
export { flashTimes } from "./flash_montage";
export { creditsFrom } from "./credits_roll";
export { waveBreaksAt, WAVE_BREAK_MS } from "./waveform_reveal";
export { tapeRun, tapeTimes } from "./tape_machine";
export { machineSteps, machineTimes } from "./state_machine";
export { gearTimes, gearTurns } from "./gear_train";
export { relaysFor, relayTimes } from "./relay_bank";
export { NEURON_FIRES, neuronResults, neuronTimes } from "./neuron";
export { perceptronRun, perceptronTimes } from "./perceptron";
export { netRun, netTimes } from "./layered_net";
export { gridSearch, PATH_DRAWS_MS, searchTimes } from "./graph_search";
export { boardTimes } from "./board";
export { queryTimes } from "./attention_arcs";
export { tokenTimes } from "./token_stream";
export { chatKeys } from "./chat_window";
export { raceTimes, ranksIn } from "./bar_race";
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
import * as portrait_initials from "./portrait_initials";
import * as script_scroll from "./script_scroll";
import * as press_clipping from "./press_clipping";
import * as year_rewind from "./year_rewind";
import * as odometer from "./odometer";
import * as flash_montage from "./flash_montage";
import * as credits_roll from "./credits_roll";
import * as code_scroll from "./code_scroll";
import * as waveform_reveal from "./waveform_reveal";
import * as tape_machine from "./tape_machine";
import * as state_machine from "./state_machine";
import * as gear_train from "./gear_train";
import * as relay_bank from "./relay_bank";
import * as neuron from "./neuron";
import * as perceptron from "./perceptron";
import * as layered_net from "./layered_net";
import * as graph_search from "./graph_search";
import * as board from "./board";
import * as attention_arcs from "./attention_arcs";
import * as token_stream from "./token_stream";
import * as chat_window from "./chat_window";
import * as bar_race from "./bar_race";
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
  portrait_initials,
  script_scroll,
  press_clipping,
  year_rewind,
  odometer,
  flash_montage,
  credits_roll,
  code_scroll,
  waveform_reveal,
  tape_machine,
  state_machine,
  gear_train,
  relay_bank,
  neuron,
  perceptron,
  layered_net,
  graph_search,
  board,
  attention_arcs,
  token_stream,
  chat_window,
  bar_race,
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
