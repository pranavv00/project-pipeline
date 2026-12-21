import { z } from "zod";
import { lateFrame, type Manifest } from "./shared";
import type { CueAt, TimedAction } from "../cues";

const year = z.int().min(1000).max(2999);
export const schema = z
  .strictObject({ from: year, to: year, spinMs: z.int().min(800).max(6000).default(1800) })
  .refine((p) => Math.abs(p.from - p.to) >= 2, "Spin across at least two years");
type Props = z.infer<typeof schema>;
/** When the counter starts to spin and when it lands. */
export function rewindSpan(p: Props, actions: readonly TimedAction[]) {
  const startMs = actions[0]?.atMs ?? 500;
  return { startMs, endMs: startMs + p.spinMs };
}
export const manifest: Manifest<"year_rewind", Props> = {
  id: "year_rewind",
  kind: "time",
  note: "A year counter spinning from one year to another, back or forward.",
  actions: ["spin"],
  cues: (p, a): CueAt[] => {
    const { startMs, endMs } = rewindSpan(p, a);
    return [
      { name: p.to < p.from ? "rewind" : "counter_roll", atMs: startMs },
      { name: "impact", atMs: endMs },
    ];
  },
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, rewindSpan(p, a).endMs),
  needsMs: (p, a) => rewindSpan(p, a).endMs + 700,
  minMs: 2000,
  maxPerChapter: 2,
};
