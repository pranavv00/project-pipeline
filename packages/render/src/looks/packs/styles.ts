import { LookPack, type LookPackId, type ScoreStyleId } from "@studio/core";
import { LOOK_FILES } from "../../tokens";

/** A short-video style as a film look: the same token file, over a clean ground. */
const style = (id: LookPackId & keyof typeof LOOK_FILES, label: string, score: ScoreStyleId) =>
  LookPack.parse({
    id,
    label,
    score,
    illustrationLabel: false,
    transitions: ["cut", "fade", "slide", "wipe"],
    tokens: LOOK_FILES[id],
    texture: {
      ground: "flat",
      grain: 0,
      dust: 0,
      scratches: 0,
      vignette: 0,
      scanlines: 0,
      drift: "none",
    },
  });

export const stylePacks = {
  "one-chart-proof": style("one-chart-proof", "One chart proof", "neutral_bed"),
  "policy-to-wallet": style("policy-to-wallet", "Policy to wallet", "neutral_bed"),
  "myth-vs-ledger": style("myth-vs-ledger", "Myth vs ledger", "terminal_pulse"),
  "minute-in-code": style("minute-in-code", "Minute in code", "neural_ambient"),
  "paper-trail": style("paper-trail", "Paper trail", "baroque_pluck"),
};
