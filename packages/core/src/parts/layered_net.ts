import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { exampleWeights, forwardPass } from "../sim/network";
import type { CueAt, TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    layers: z.array(z.int().min(1).max(8)).min(2).max(5).describe("Units in each layer"),
    layerNames: z.array(text(16)).max(5).default([]),
    outputs: z.array(text(14)).max(8).default([]).describe("A name for each output unit"),
    inputs: z.array(z.number().min(-1).max(1)).min(1).max(8),
    /** weights[layer][to][from]. Left out, the net gets repeatable example weights from weightSeed. */
    weights: z.array(z.array(z.array(z.number().min(-5).max(5)))).optional(),
    weightSeed: z.int().nonnegative().default(1),
    activation: z.enum(["relu", "sigmoid", "tanh"]).default("tanh"),
    msPerLayer: z.int().min(300).max(2500).default(700),
  })
  .superRefine((p, ctx) => {
    if (p.inputs.length !== p.layers[0])
      refuse(ctx, `Give ${p.layers[0]} inputs, one for each unit of the first layer`, ["inputs"]);
    if (p.layerNames.length && p.layerNames.length !== p.layers.length)
      refuse(ctx, "Name every layer or none", ["layerNames"]);
    if (p.outputs.length && p.outputs.length !== p.layers.at(-1))
      refuse(ctx, "Name every output unit or none", ["outputs"]);
    const fits =
      !p.weights ||
      (p.weights.length === p.layers.length - 1 &&
        p.weights.every(
          (layer, l) =>
            layer.length === p.layers[l + 1] && layer.every((row) => row.length === p.layers[l]),
        ));
    if (!fits) refuse(ctx, "Shape the weights to the layers: [layer][to][from]", ["weights"]);
  });
type Props = z.infer<typeof schema>;
/** The weights in use and the value of every unit. */
export function netRun(p: Props) {
  const weights = p.weights ?? exampleWeights(p.layers, p.weightSeed);
  return { weights, values: forwardPass(p.inputs, weights, p.activation) };
}
/** When each layer passes its values on. */
export const netTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.layers.length - 1, p.msPerLayer, actions, "step", 900);
const endsAt = (p: Props, a: readonly TimedAction[]) => netTimes(p, a).at(-1)! + p.msPerLayer;
export const manifest: Manifest<"layered_net", Props> = {
  id: "layered_net",
  kind: "network",
  note: "A layered network whose signal passes forward with real sums at every unit.",
  actions: ["step"],
  cues: (p, a): CueAt[] => [
    ...netTimes(p, a).map((atMs) => ({ name: "tick" as const, atMs })),
    { name: "ping", atMs: endsAt(p, a) },
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, endsAt(p, a)),
  needsMs: (p, a) => endsAt(p, a) + 700,
  minMs: 2600,
  maxPerChapter: 2,
};
