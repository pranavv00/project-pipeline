import type { FC } from "react";
import type { ComponentId, ComponentProps, DesignTokens, Language, VoicedLine } from "@studio/core";
import type { Stage } from "../layout/safe-area";
import type { PlacedText } from "../layout/text";

/** What a component may know: its props, the brand, the frame size and the scene's length. */
export interface SceneContext {
  tokens: DesignTokens;
  stage: Stage;
  fps: number;
  durationInFrames: number;
  /** For the few labels a component writes itself, such as "Source". */
  language: Language;
  /**
   * The lines spoken over this scene, timed from the scene's start. Only
   * kinetic_captions draws them: it is the one component whose text is the narration.
   */
  lines: VoicedLine[];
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
