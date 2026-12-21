import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { effectWav, mixReelAudio } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import {
  soundKits,
  soundNames,
  placeFilmEffects,
  pcmWave,
  rate,
  type KitCueName,
  type KitLook,
} from "@studio/media/sfx/kits";
import type { Command } from "../command";

// Same action reel for every look. Leave room for the riser before the final hit.
const sequence: [number, KitCueName][] = [
  [150, "projector_start"],
  [1150, "projector_loop"],
  [2250, "card_in"],
  [2820, "type_key"],
  [3550, "carriage_return"],
  [4200, "stamp"],
  [4800, "page_turn"],
  [5400, "card_out"],
  [6000, "relay_click"],
  [6650, "gear_turn"],
  [7270, "tape_step"],
  [7900, "stone_place"],
  [8500, "chess_move"],
  [9100, "checker_move"],
  [9700, "tick"],
  [10300, "counter_roll"],
  [10900, "ruler_slide"],
  [11500, "ping"],
  [12100, "bell"],
  [12900, "static_burst"],
  [13500, "glitch"],
  [14500, "rewind"],
  [15100, "impact"],
  [15700, "heartbeat"],
  [16300, "whoosh"],
  [17700, "riser"],
  [18300, "boom"],
];

// A sparse, repeatable pulse gives the mixer's reference channel a measurable level.
// The gaps between notes leave the foley exposed without needing a voice provider.
function referenceTrack() {
  const samples = new Float32Array(20 * rate);
  const notes = [147, 165, 196, 220, 196, 165, 147, 110];
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const age = t % 1.25;
    const hz = notes[Math.floor(t / 1.25) % notes.length]!;
    const phase = 2 * Math.PI * hz * age;
    samples[i] =
      0.45 *
      (Math.sin(phase) + 0.25 * Math.sin(2 * phase)) *
      Math.min(1, age * 6) *
      Math.exp(-1.6 * age) *
      Math.min(1, (1.25 - age) * 6);
  }
  return pcmWave(samples, 1);
}

/** Mix a twenty-second comparison reel with every action in one look's kit. */
export function mixKitDemo(look: KitLook, output: string) {
  return temporary(async (dir) => {
    const voice = join(dir, "pulse.wav");
    await writeFile(voice, referenceTrack());
    const cues = sequence.map(([atMs, name]) => ({ ...soundKits[look][name], atMs }));
    // Solo the effects forward in the listening copy, preserving relative kit levels.
    const effects = placeFilmEffects(cues, [], 20000).map((cue) => ({
      ...cue,
      gain: cue.gain * 2.6,
    }));
    return mixReelAudio({ voice, words: [], cues: effects, output });
  });
}

export const sfxSheetCommand: Command = {
  name: "sfx-sheet",
  usage: "sfx-sheet",
  summary: "Write every sound and a 20-second demo for each look pack.",
  async run({ out }) {
    const dir = ".studio/proofs/sfx";
    await mkdir(dir, { recursive: true });
    for (const name of soundNames) await writeFile(join(dir, name + ".wav"), effectWav(name));
    out(`Wrote ${soundNames.length} sounds to ${dir}/`);
    for (const look of Object.keys(soundKits) as KitLook[]) {
      const file = `demo-${look}.wav`;
      const result = await mixKitDemo(look, join(dir, file));
      out(
        `${file}  20 s  ${result.placed.length} hits  ${result.lufs} LUFS  ${result.truePeakDbtp} dBTP`,
      );
    }
    return 0;
  },
};
