import { z } from "zod";

export const CueName = z.enum([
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
]);
export type CueName = z.infer<typeof CueName>;
/** Relative to scene start. */
export const CueAt = z.strictObject({ name: CueName, atMs: z.number().nonnegative() });
export type CueAt = z.infer<typeof CueAt>;
/** On the full film clock, before the mixer protects speech. */
export const Cue = CueAt.extend({ sceneId: z.string(), chapterId: z.string() });
export type Cue = z.infer<typeof Cue>;
export const TimedAction = z.strictObject({
  action: z.string().min(1).max(24),
  atMs: z.number().nonnegative(),
});
export type TimedAction = z.infer<typeof TimedAction>;
