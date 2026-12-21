import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { linearlySeparable, trainPerceptron } from "../sim/perceptron";
import type { CueAt, TimedAction } from "../cues";

/** Corrections a scene has time for. */
const MAX_UPDATES = 40;
const axis = z.number().min(-1).max(1);
export const schema = z
  .strictObject({
    title: text(50).optional(),
    classes: z.tuple([text(18), text(18)]).describe("Names for label 0 and label 1"),
    points: z
      .array(z.strictObject({ x: axis, y: axis, label: z.union([z.literal(0), z.literal(1)]) }))
      .min(3)
      .max(30),
    rate: z.number().min(0.05).max(1).default(0.5),
    /** Only for points no line can separate, such as XOR: how many corrections to show. */
    tries: z.int().min(4).max(MAX_UPDATES).default(12),
    msPerUpdate: z.int().min(150).max(1500).default(340),
  })
  .superRefine((p, ctx) => {
    if (new Set(p.points.map((q) => q.label)).size < 2)
      return refuse(ctx, "Give points of both classes", ["points"]);
    const spots = p.points.map((q) => `${q.x} ${q.y}`);
    if (new Set(spots).size !== spots.length)
      return refuse(ctx, "Put each point somewhere of its own", ["points"]);
    if (linearlySeparable(p.points) && !trainPerceptron(p.points, p.rate, MAX_UPDATES).settled)
      refuse(
        ctx,
        `A line exists, but learning it takes over ${MAX_UPDATES} corrections. Move the classes apart`,
        ["points"],
      );
  });
type Props = z.infer<typeof schema>;
/** Every state on screen, and whether the last one gets every point right. */
export const perceptronRun = (p: Props) =>
  trainPerceptron(p.points, p.rate, linearlySeparable(p.points) ? MAX_UPDATES : p.tries);
export function perceptronTimes(p: Props, actions: readonly TimedAction[]) {
  return stepTimes(perceptronRun(p).states.length - 1, p.msPerUpdate, actions, "step", 800);
}
const endsAt = (p: Props, a: readonly TimedAction[]) =>
  perceptronTimes(p, a).at(-1)! + p.msPerUpdate;
export const manifest: Manifest<"perceptron", Props> = {
  id: "perceptron",
  kind: "network",
  note: "A perceptron really learning a line between two classes of points. XOR defeats it.",
  actions: ["step"],
  cues: (p, a): CueAt[] => [
    ...perceptronTimes(p, a).map((atMs) => ({ name: "tick" as const, atMs })),
    { name: perceptronRun(p).settled ? "ping" : "stamp", atMs: endsAt(p, a) },
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, endsAt(p, a)),
  needsMs: (p, a) => endsAt(p, a) + 900,
  minMs: 3000,
  maxPerChapter: 2,
};
