import { z } from "zod";
import { lateFrame, text, type Manifest } from "./shared";
import type { CueAt, TimedAction } from "../cues";

/**
 * Pictures held for less than this would change more than three times a second,
 * which can trigger seizures. https://www.w3.org/TR/WCAG22/#three-flashes-or-below-threshold
 */
const SHORTEST_MS = 340;

export const schema = z
  .strictObject({
    /** TV static before the first picture. */
    staticMs: z.int().min(0).max(2000).default(600),
    flashes: z
      .array(
        z.strictObject({
          /** A scene carried in the render input, in `quoted` or in its own scenes. */
          sceneId: z.string().regex(/^S\d+$/),
          /** The frozen frame, counted from that scene's start. */
          frame: z.int().nonnegative(),
          year: text(16),
        }),
      )
      .min(2)
      .max(16),
    /** How long the first and last pictures hold. The ones between speed up evenly. */
    firstMs: z.int().min(SHORTEST_MS).max(2500).default(850),
    lastMs: z.int().min(SHORTEST_MS).max(2500).default(SHORTEST_MS),
    /** Lands on the boom, once the pictures stop. */
    title: text(48).optional(),
  })
  .refine((p) => p.lastMs <= p.firstMs, "The pictures must speed up, not slow down");
type Props = z.infer<typeof schema>;

/** When each picture cuts in, and when the boom lands. An anchored boom fits the pictures to it. */
export function flashTimes(p: Props, actions: readonly TimedAction[]) {
  const n = p.flashes.length;
  const ratio = p.lastMs / p.firstMs;
  const at: number[] = [];
  let now = p.staticMs;
  for (let i = 0; i < n; i++) {
    at.push(now);
    now += p.firstMs * ratio ** (i / (n - 1));
  }
  const boom = actions.find((a) => a.action === "boom" && a.atMs >= now);
  return { at, boomMs: boom?.atMs ?? now };
}
export const manifest: Manifest<"flash_montage", Props> = {
  id: "flash_montage",
  kind: "structure",
  note: "Frozen frames of the film's own scenes with their years, cut faster until a boom.",
  actions: ["boom"],
  cues: (p, a): CueAt[] => {
    const { at, boomMs } = flashTimes(p, a);
    return [
      ...(p.staticMs ? [{ name: "static_burst" as const, atMs: 0 }] : []),
      ...at.map((atMs) => ({ name: "heartbeat" as const, atMs })),
      { name: "boom", atMs: boomMs },
    ];
  },
  busiestAt: (p, durationMs, a) =>
    p.title
      ? lateFrame(durationMs, flashTimes(p, a).boomMs)
      : Math.min(durationMs - 1, flashTimes(p, a).at.at(-1)! + 200),
  needsMs: (p, a) => flashTimes(p, a).boomMs + 900,
  minMs: 2000,
  maxPerChapter: 1,
  filledByCode: true,
};
