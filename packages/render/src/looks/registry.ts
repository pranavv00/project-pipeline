import type { LookPackId, LookPack } from "@studio/core";
import { engraving } from "./packs/engraving";
import { photoPrint } from "./packs/photo-print";
import { crtGreen } from "./packs/crt-green";
import { winter } from "./packs/winter";
import { amberCrt } from "./packs/amber-crt";
import { neuralNavy } from "./packs/neural-navy";
import { studioClean } from "./packs/studio-clean";
import { newsroom } from "./packs/newsroom";
import { stylePacks } from "./packs/styles";

/** Every look a chapter can wear. */
export const LOOK_PACKS: Record<LookPackId, LookPack> = {
  engraving,
  photo_print: photoPrint,
  crt_green: crtGreen,
  winter: winter,
  amber_crt: amberCrt,
  neural_navy: neuralNavy,
  studio_clean: studioClean,
  newsroom: newsroom,
  ...stylePacks,
};
