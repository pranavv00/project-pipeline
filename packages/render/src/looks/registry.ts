import type { LookPackId, LookPack } from "@studio/core";
import { engraving } from "./packs/engraving";

export const LOOK_PACKS: Partial<Record<LookPackId, LookPack>> = { engraving };
