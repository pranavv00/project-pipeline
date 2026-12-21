import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    states: z.array(text(12)).min(2).max(6),
    transitions: z
      .array(z.strictObject({ from: text(12), on: text(8), to: text(12) }))
      .min(1)
      .max(9),
    start: text(12),
    accept: z.array(text(12)).max(6).default([]),
    inputs: z.array(text(8)).min(1).max(12).describe("What the machine reads, in order"),
    msPerStep: z.int().min(300).max(2000).default(700),
  })
  .superRefine((p, ctx) => {
    if (new Set(p.states).size !== p.states.length)
      return refuse(ctx, "Name each state once", ["states"]);
    const named = [p.start, ...p.accept, ...p.transitions.flatMap((t) => [t.from, t.to])];
    const unknown = named.find((s) => !p.states.includes(s));
    if (unknown) return refuse(ctx, `${unknown} is not one of the states`, ["states"]);
    const cases = p.transitions.map((t) => t.from + " on " + t.on);
    const twice = cases.find((c, i) => cases.indexOf(c) !== i);
    if (twice) return refuse(ctx, `${twice} leads to two places`, ["transitions"]);
    const pairs = p.transitions.map((t) => t.from + ">" + t.to);
    if (pairs.some((x) => pairs.filter((y) => y === x).length > 2))
      return refuse(ctx, "Draw at most two inputs on one arrow", ["transitions"]);
    let at = p.start;
    for (const [i, on] of p.inputs.entries()) {
      const next = p.transitions.find((t) => t.from === at && t.on === on);
      if (!next) return refuse(ctx, `${at} has no arrow for ${on}`, ["inputs", i]);
      at = next.to;
    }
  });
type Props = z.infer<typeof schema>;
/** The transition each input takes, as an index into the props. */
export function machineSteps(p: Props): number[] {
  let at = p.start;
  return p.inputs.map((on) => {
    const i = p.transitions.findIndex((t) => t.from === at && t.on === on);
    at = p.transitions[i]!.to;
    return i;
  });
}
export const machineTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.inputs.length, p.msPerStep, actions, "step", 900);
export const manifest: Manifest<"state_machine", Props> = {
  id: "state_machine",
  kind: "system",
  note: "States and arrows, with a token that follows the given inputs.",
  actions: ["step"],
  cues: (p, a) => machineTimes(p, a).map((atMs) => ({ name: "relay_click", atMs })),
  busiestAt: (p, durationMs, a) =>
    lateFrame(durationMs, machineTimes(p, a).at(-1)! + p.msPerStep * 0.6),
  needsMs: (p, a) => machineTimes(p, a).at(-1)! + p.msPerStep + 600,
  minMs: 2800,
  maxPerChapter: 2,
};
