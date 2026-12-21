import type { FilmPlan, SpokenWord } from "@studio/core";
import { mixReelAudio, type ReelMix } from "./index";
import { soundKits } from "./kits";
import { placeFilmEffects } from "./placement";

export interface FilmMix extends Omit<ReelMix, "cues" | "words"> {
  words: readonly SpokenWord[];
  durationMs: number;
}

/** Voice each picture cue with its chapter's sound kit, clear of speech and spoken numbers, then mix. */
export async function mixFilmAudio(film: FilmPlan, { durationMs, ...tracks }: FilmMix) {
  const cues = film.chapters.flatMap(({ chapter, cues }) =>
    cues.map(({ name, atMs }) => ({ atMs, ...soundKits[chapter.look][name] })),
  );
  const mix = await mixReelAudio({
    ...tracks,
    cues: placeFilmEffects(cues, tracks.words, durationMs),
  });
  return { ...mix, dropped: cues.length - mix.placed.length };
}
