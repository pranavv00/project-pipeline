import { chapterTitle } from "./chapter-title";
import { nameCard } from "./name-card";
import { typewriterPage } from "./typewriter-page";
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
