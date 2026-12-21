import { chapterTitle } from "./chapter-title";
import { nameCard } from "./name-card";
import { typewriterPage } from "./typewriter-page";
import { portraitInitials } from "./portrait-initials";
import { scriptScroll } from "./script-scroll";
import { pressClipping } from "./press-clipping";
import { yearRewind } from "./year-rewind";
import { odometer } from "./odometer";
import { flashMontage } from "./flash-montage";
import { creditsRoll } from "./credits-roll";
import { codeScroll } from "./code-scroll";
import { waveformReveal } from "./waveform-reveal";
import { tapeMachine } from "./tape-machine";
import { stateMachine } from "./state-machine";
import { gearTrain } from "./gear-train";
import { relayBank } from "./relay-bank";
import { neuron } from "./neuron";
import { perceptron } from "./perceptron";
import { layeredNet } from "./layered-net";
import { graphSearch } from "./graph-search";
import { board } from "./board";
import { attentionArcs } from "./attention-arcs";
import { tokenStream } from "./token-stream";
import { chatWindow } from "./chat-window";
import { barRace } from "./bar-race";
import type { Registry } from "../component-types";
import { barChart } from "./bar-chart";
import { bulletList } from "./bullet-list";
import { codeBlock } from "./code-block";
import { comparison } from "./comparison";
import { deviceMockup } from "./device-mockup";
import { documentHighlight } from "./document-highlight";
import { endCard } from "./end-card";
import { flowChain } from "./flow-chain";
import { headlineCard } from "./headline-card";
import { kineticCaptions } from "./kinetic-captions";
import { lineChart } from "./line-chart";
import { lowerThird } from "./lower-third";
import { mapCallout } from "./map-callout";
import { quoteCard } from "./quote-card";
import { sourceCard } from "./source-card";
import { statCallout } from "./stat-callout";
import { timeline } from "./timeline";
import { verdictStamp } from "./verdict-stamp";
import { workedMath } from "./worked-math";

/** One entry per ComponentId. A missing or extra key is a type error. */
export const COMPONENTS: Registry = {
  chapter_title: chapterTitle,
  name_card: nameCard,
  typewriter_page: typewriterPage,
  portrait_initials: portraitInitials,
  script_scroll: scriptScroll,
  press_clipping: pressClipping,
  year_rewind: yearRewind,
  odometer,
  flash_montage: flashMontage,
  credits_roll: creditsRoll,
  code_scroll: codeScroll,
  waveform_reveal: waveformReveal,
  tape_machine: tapeMachine,
  state_machine: stateMachine,
  gear_train: gearTrain,
  relay_bank: relayBank,
  neuron,
  perceptron,
  layered_net: layeredNet,
  graph_search: graphSearch,
  board,
  attention_arcs: attentionArcs,
  token_stream: tokenStream,
  chat_window: chatWindow,
  bar_race: barRace,
  headline_card: headlineCard,
  kinetic_captions: kineticCaptions,
  lower_third: lowerThird,
  stat_callout: statCallout,
  bar_chart: barChart,
  line_chart: lineChart,
  comparison,
  bullet_list: bulletList,
  quote_card: quoteCard,
  code_block: codeBlock,
  device_mockup: deviceMockup,
  timeline,
  map_callout: mapCallout,
  source_card: sourceCard,
  end_card: endCard,
  flow_chain: flowChain,
  worked_math: workedMath,
  verdict_stamp: verdictStamp,
  document_highlight: documentHighlight,
};
