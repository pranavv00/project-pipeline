import type { CueName, FilmPlan } from "@studio/core";
import { pictureSounds as sounds, type SfxCue } from "./cues";
import { mixReelAudio, type ReelMix } from "./index";

export const defaultFilmSounds = {
  type_key: sounds.character,
  carriage_return: sounds.alert,
  stamp: sounds.punch,
  page_turn: sounds.move,
  projector_start: sounds.setup,
  projector_loop: sounds.typing,
  relay_click: sounds.process,
  gear_turn: sounds.typing,
  tape_step: sounds.counter,
  stone_place: sounds.question,
  chess_move: sounds.card,
  checker_move: sounds.cut,
  static_burst: sounds.signalLoss,
  heartbeat: sounds.punch,
  boom: sounds.punch,
  riser: sounds.setup,
  whoosh: sounds.entrance,
  glitch: sounds.distortion,
  tick: sounds.counter,
  ping: sounds.marker,
  counter_roll: sounds.typing,
  ruler_slide: sounds.move,
  card_in: sounds.card,
  card_out: sounds.move,
  impact: sounds.punch,
  bell: sounds.alert,
  rewind: sounds.problem,
} satisfies Record<CueName, Omit<SfxCue, "atMs">>;

/** Preserve picture times and names alongside actual hits after speech protection and thinning. */
export function mixFilmAudio(film: FilmPlan, tracks: Omit<ReelMix, "cues">) {
  const cues = film.chapters.flatMap((c) =>
    c.cues.map((cue) => ({ ...cue, ...defaultFilmSounds[cue.name] })),
  );
  return mixReelAudio({ ...tracks, cues });
}
