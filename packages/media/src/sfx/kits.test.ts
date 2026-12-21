import { expect, it } from "vitest";
import { soundKits, soundNames } from "./kits";

// Cue vocabulary and look IDs from the lf1 film spine.
const cues = [
  "type_key",
  "carriage_return",
  "stamp",
  "page_turn",
  "projector_start",
  "projector_loop",
  "relay_click",
  "gear_turn",
  "tape_step",
  "stone_place",
  "chess_move",
  "checker_move",
  "static_burst",
  "heartbeat",
  "boom",
  "riser",
  "whoosh",
  "glitch",
  "tick",
  "ping",
  "counter_roll",
  "ruler_slide",
  "card_in",
  "card_out",
  "impact",
  "bell",
  "rewind",
] as const;
const looks = [
  "engraving",
  "photo_print",
  "crt_green",
  "winter",
  "amber_crt",
  "neural_navy",
  "studio_clean",
  "newsroom",
  "one-chart-proof",
  "policy-to-wallet",
  "myth-vs-ledger",
  "minute-in-code",
  "paper-trail",
] as const;

it("makes every cue audible in every look pack", () => {
  expect(Object.keys(soundKits).sort()).toEqual([...looks].sort());
  for (const look of looks) {
    expect(Object.keys(soundKits[look]).sort()).toEqual([...cues].sort());
    for (const name of cues) {
      const { sound, gain } = soundKits[look][name];
      expect(soundNames).toContain(sound);
      expect(gain).toBeGreaterThan(0);
      expect(gain).toBeLessThanOrEqual(1);
    }
  }
  expect(soundKits.engraving.type_key.sound).toBe("typewriter-key");
  expect(soundKits.crt_green.type_key.sound).toBe("terminal-key");
  expect(soundKits.engraving.type_key.gain).toBeGreaterThan(soundKits.crt_green.type_key.gain);
});
