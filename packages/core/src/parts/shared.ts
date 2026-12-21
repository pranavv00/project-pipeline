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
  maxMs?: number;
  maxPerChapter: number;
  looks?: readonly LookPackId[];
}
