import { z } from "zod";
import { lateFrame, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    relays: z.int().min(3).max(8).default(6),
    from: z.int().min(0).max(255).default(0),
    /** Each step adds this many. */
    add: z.int().min(1).max(128).default(1),
    steps: z.int().min(1).max(24).default(8),
    msPerStep: z.int().min(180).max(2000).default(380),
  })
  .refine((p) => p.from + p.add * p.steps < 2 ** p.relays, {
    message: "The last number needs more relays than there are",
    path: ["relays"],
  });
type Props = z.infer<typeof schema>;
export const relayTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.steps, p.msPerStep, actions);
/** Which relays are closed for a number, largest place first. */
export const relaysFor = (p: Pick<Props, "relays">, value: number) =>
  Array.from({ length: p.relays }, (_, i) => Boolean((value >> (p.relays - 1 - i)) & 1));
export const manifest: Manifest<"relay_bank", Props> = {
  id: "relay_bank",
  kind: "system",
  note: "A row of relays that counts in binary, each one clicking open or closed.",
  actions: ["step"],
  cues: (p, a) => relayTimes(p, a).map((atMs) => ({ name: "relay_click", atMs })),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, relayTimes(p, a).at(-1)!),
  needsMs: (p, a) => relayTimes(p, a).at(-1)! + 900,
  minMs: 2400,
  maxPerChapter: 2,
};
