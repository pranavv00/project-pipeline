import type { FC, ReactNode } from "react";
import type {
  TimedAction,
  ComponentId,
  ComponentProps,
  DesignTokens,
  Language,
  VoicedLine,
} from "@studio/core";
import type { Stage } from "../layout/safe-area";
import type { PlacedText } from "../layout/text";

/** What a component may know: its props, the brand, the frame size and the scene's length. */
export interface SceneContext {
  seed?: number;
  actions?: TimedAction[];
  tokens: DesignTokens;
  stage: Stage;
  fps: number;
  /** The scene's own length, not counting any overlap with the next scene's transition. */
  durationInFrames: number;
  /** For the few labels a component writes itself, such as "Source". */
  language: Language;
  /**
   * The lines spoken over this scene, timed from the scene's start. Components
   * use them to time a reveal or a number to the voice; only kinetic_captions
   * draws them.
   */
  lines: VoicedLine[];
  /** The first scene of the video: its first frame must already show the hook. */
  opening: boolean;
  /** The next scene arrives on a hard cut (or this is the last scene), so this one exits itself. */
  endsOnCut: boolean;
  /** Draws another scene of the film, frozen at a frame, in its own look. For flash_montage. */
  quote?: (sceneId: string, frame: number) => ReactNode;
  /** The look's stock (grain, dust, scanlines), for a part that draws its own. See drawsOwnStock. */
  stock?: (frame: number) => ReactNode;
}

/** Every text box a component draws, placed and fitted. Tests check these against the safe area. */
export interface Layout {
  texts: Record<string, PlacedText>;
}

export interface ComponentDef<K extends ComponentId, L extends Layout = Layout> {
  /** Pure: the same props, context and frame give the same boxes. */
  layout(props: ComponentProps[K], ctx: SceneContext, frame: number): L;
  View: FC<{ props: ComponentProps[K]; ctx: SceneContext }>;
}

export type Registry = { [K in ComponentId]: ComponentDef<K, Layout> };
