import { z } from "zod";
import { lateFrame, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z.strictObject({
  title: text(50).optional(),
  gears: z
    .array(z.strictObject({ teeth: z.int().min(8).max(60), label: text(20) }))
    .min(2)
    .max(5),
  /** Each step pushes the first gear on by this many teeth. */
  teethPerStep: z.int().min(1).max(30).default(4),
  steps: z.int().min(1).max(20).default(6),
  msPerStep: z.int().min(250).max(2000).default(480),
});
type Props = z.infer<typeof schema>;
export const gearTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.steps, p.msPerStep, actions, "turn");
/** Turns each gear has made once `teeth` teeth have passed. Neighbours turn opposite ways. */
export const gearTurns = (p: Props, teeth: number) =>
  p.gears.map((g, i) => ((i % 2 ? -1 : 1) * teeth) / g.teeth);
export const manifest: Manifest<"gear_train", Props> = {
  id: "gear_train",
  kind: "system",
  note: "Two to five meshing gears turning in their true ratios, with turns counted.",
  actions: ["turn"],
  cues: (p, a) => gearTimes(p, a).map((atMs) => ({ name: "gear_turn", atMs })),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, gearTimes(p, a).at(-1)!),
  needsMs: (p, a) => gearTimes(p, a).at(-1)! + p.msPerStep + 400,
  minMs: 2400,
  maxPerChapter: 2,
};
