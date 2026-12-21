import { z } from "zod";
import type { ComponentId } from "../components";
import type { CueAt, TimedAction } from "../cues";
import type { LookPackId } from "../look-pack";

export const text = (max: number) => z.string().trim().min(1).max(max);
export type PartKind =
  | "people"
  | "time"
  | "text"
  | "document"
  | "data"
  | "system"
  | "game"
  | "network"
  | "language"
  | "code"
  | "place"
  | "structure"
  | "media";

export interface Manifest<K extends ComponentId, P> {
  id: K;
  kind: PartKind;
  note: string;
  actions: readonly string[];
  cues: (props: P, actions: readonly TimedAction[]) => CueAt[];
  busiestAt: (props: P, durationMs: number, actions: readonly TimedAction[]) => number;
  minMs: number;
  /** How long this one needs to finish what its props ask for, such as a machine that must halt. */
  needsMs?: (props: P, actions: readonly TimedAction[]) => number;
  maxMs?: number;
  maxPerChapter: number;
  looks?: readonly LookPackId[];
  /** Its content comes from the film itself, so code fills it and a planner is never offered it. */
  filledByCode?: boolean;
}

/**
 * When each of `count` steps happens: on the words that anchor it, then at an
 * even rate. The picture and the mixer both read these times.
 */
export function stepTimes(
  count: number,
  everyMs: number,
  actions: readonly TimedAction[],
  action = "step",
  startMs = 600,
): number[] {
  const said = actions.filter((a) => a.action === action).map((a) => a.atMs);
  const times: number[] = [];
  for (let i = 0; i < count; i++)
    times.push(said[i] ?? (i === 0 ? startMs : times[i - 1]! + everyMs));
  return times;
}

/** Late in the scene, and after the last thing has landed. */
export const lateFrame = (durationMs: number, lastMs: number) =>
  Math.min(durationMs - 1, Math.max(durationMs * 0.84, lastMs + 420));

/** Report a problem the simulation found as a schema issue. */
export function refuse(ctx: z.RefinementCtx, message: string, path: PropertyKey[] = []) {
  ctx.addIssue({ code: "custom", message, path });
}
