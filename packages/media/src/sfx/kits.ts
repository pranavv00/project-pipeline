import type { CueName, LookPackId } from "@studio/core";
import type { SfxCue } from "./cues";
import type { SfxName } from "./sounds";

export { soundNames, pcmWave, rate } from "./sounds";
export { placeFilmEffects } from "./placement";
const hit = (sound: SfxName, gain: number) => ({ sound, gain });

// Keep the identity of physical objects across eras. Change the interface and transitions.
const clean = {
  type_key: hit("terminal-key", 0.11),
  carriage_return: hit("key-press", 0.23),
  stamp: hit("stamp", 0.39),
  page_turn: hit("page-turn", 0.25),
  projector_start: hit("projector-start", 0.24),
  projector_loop: hit("projector-loop", 0.105),
  relay_click: hit("relay-click", 0.21),
  gear_turn: hit("gear-turn", 0.27),
  tape_step: hit("tape-step", 0.23),
  stone_place: hit("go-stone", 0.38),
  chess_move: hit("chess-piece", 0.39),
  checker_move: hit("checker", 0.29),
  static_burst: hit("static-burst", 0.14),
  heartbeat: hit("heartbeat", 0.31),
  boom: hit("deep-boom", 0.35),
  riser: hit("riser", 0.16),
  whoosh: hit("whoosh-short", 0.23),
  glitch: hit("glitch-skip", 0.18),
  tick: hit("click-soft", 0.28),
  ping: hit("ping", 0.22),
  counter_roll: hit("counter-roll", 0.3),
  ruler_slide: hit("ruler-slide", 0.28),
  card_in: hit("card-in", 0.29),
  card_out: hit("card-out", 0.23),
  impact: hit("impact-bass-1", 0.34),
  bell: hit("bell", 0.19),
  rewind: hit("rewind", 0.21),
} satisfies Record<CueName, Omit<SfxCue, "atMs">>;

export type KitCueName = keyof typeof clean;
type Kit = Record<KitCueName, Omit<SfxCue, "atMs">>;

const paper: Kit = {
  ...clean,
  type_key: hit("typewriter-key", 0.36),
  carriage_return: hit("carriage-return", 0.31),
  whoosh: hit("page-turn", 0.29),
  tick: hit("relay-click", 0.12),
  ping: hit("bell", 0.17),
  glitch: hit("tape-step", 0.24),
  impact: hit("stamp", 0.42),
};
const terminal: Kit = {
  ...clean,
  type_key: hit("terminal-key", 0.095),
  carriage_return: hit("relay-click", 0.23),
  card_in: hit("click-soft", 0.25),
  card_out: hit("key-press", 0.18),
  glitch: hit("glitch-tear", 0.16),
  tick: hit("click", 0.105),
  bell: hit("chime", 0.16),
};

export const soundKits = {
  engraving: paper,
  photo_print: {
    ...paper,
    projector_start: hit("projector-start", 0.32),
    glitch: hit("static-burst", 0.15),
    card_in: hit("stamp", 0.26),
  },
  crt_green: terminal,
  winter: {
    ...clean,
    whoosh: hit("whoosh-cinematic", 0.14),
    card_out: hit("whoosh", 0.16),
    glitch: hit("glitch-3", 0.12),
    ping: hit("chime", 0.14),
  },
  amber_crt: {
    ...terminal,
    type_key: hit("key-press", 0.12),
    glitch: hit("glitch-2", 0.18),
    ping: hit("notification", 0.19),
  },
  neural_navy: {
    ...clean,
    card_in: hit("whoosh-short", 0.19),
    card_out: hit("whoosh", 0.16),
    ping: hit("sparkle", 0.16),
    glitch: hit("glitch-1", 0.14),
  },
  studio_clean: clean,
  newsroom: {
    ...clean,
    type_key: hit("typewriter-key", 0.22),
    carriage_return: hit("carriage-return", 0.21),
    glitch: hit("static-burst", 0.14),
    tick: hit("click", 0.12),
  },
  "one-chart-proof": { ...clean, tick: hit("click", 0.12), ping: hit("chime", 0.2) },
  "policy-to-wallet": { ...paper, card_in: hit("page-turn", 0.22), ping: hit("chime", 0.18) },
  "myth-vs-ledger": { ...clean, card_in: hit("stamp", 0.34), impact: hit("deep-boom", 0.3) },
  "minute-in-code": {
    ...terminal,
    glitch: hit("glitch-skip", 0.17),
    ping: hit("notification", 0.17),
  },
  "paper-trail": { ...paper, card_out: hit("page-turn", 0.21), tick: hit("click-soft", 0.26) },
} satisfies Record<LookPackId, Kit>;

export type KitLook = keyof typeof soundKits;
