import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import type { CueAt, TimedAction } from "../cues";

const bit = z.union([z.literal(0), z.literal(1)]);
export const schema = z
  .strictObject({
    title: text(50).optional(),
    inputs: z
      .array(
        z.strictObject({
          label: text(16),
          weight: z
            .int()
            .min(-3)
            .max(3)
            .refine((w) => w !== 0, "A weight of 0 is no connection")
            .default(1),
        }),
      )
      .min(2)
      .max(4),
    threshold: z.int().min(-9).max(9),
    output: text(16),
    /** What the inputs carry each time, one row per case. */
    cases: z.array(z.array(bit)).min(1).max(8),
    msPerCase: z.int().min(500).max(3000).default(900),
  })
  .superRefine((p, ctx) => {
    p.cases.forEach((c, i) => {
      if (c.length !== p.inputs.length)
        refuse(ctx, `Give case ${i + 1} one value for each input`, ["cases", i]);
    });
  });
type Props = z.infer<typeof schema>;
/** What the unit adds up for each case, and whether that reaches the threshold. */
export const neuronResults = (p: Props) =>
  p.cases.map((c) => {
    const sum = p.inputs.reduce((n, input, i) => n + input.weight * (c[i] ?? 0), 0);
    return { sum, fires: sum >= p.threshold };
  });
export const neuronTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.cases.length, p.msPerCase, actions, "step", 700);
/** The share of a case spent on the way in. The unit then fires, or does not. */
export const NEURON_FIRES = 0.45;
export const manifest: Manifest<"neuron", Props> = {
  id: "neuron",
  kind: "network",
  note: "A McCulloch-Pitts neuron adding its inputs and firing at a threshold, case by case.",
  actions: ["step"],
  cues: (p, a): CueAt[] => {
    const results = neuronResults(p);
    return neuronTimes(p, a).flatMap((atMs, i) => [
      { name: "tick" as const, atMs },
      ...(results[i]!.fires
        ? [{ name: "ping" as const, atMs: atMs + p.msPerCase * NEURON_FIRES }]
        : []),
    ]);
  },
  busiestAt: (p, durationMs, a) =>
    lateFrame(durationMs, neuronTimes(p, a).at(-1)! + p.msPerCase * 0.4),
  needsMs: (p, a) => neuronTimes(p, a).at(-1)! + p.msPerCase + 500,
  minMs: 2800,
  maxPerChapter: 2,
};
