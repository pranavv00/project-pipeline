import type { CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import { linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import type {
  TransitionPresentation,
  TransitionPresentationComponentProps,
} from "@remotion/transitions";
import type { DesignTokens, SceneTransition } from "@studio/core";
import { lookEasing, msToFrames } from "./motion";

/**
 * How one scene hands over to the next. Fades, slides and wipes overlap the
 * two scenes, using @remotion/transitions' TransitionSeries
 * (https://www.remotion.dev/docs/transitions/transitionseries); a cut does not.
 * The presentations below are ours so each look moves its own way.
 */

type Push = { travel: number; vertical: boolean } & Record<string, unknown>;

/** The incoming scene pushes the outgoing one aside, both easing, the outgoing one fading early. */
function PushPresentation({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps,
}: TransitionPresentationComponentProps<Push>) {
  const { travel, vertical } = passedProps;
  const entering = presentationDirection === "entering";
  const offset = entering ? (1 - p) * travel : -p * travel * 0.5;
  const style: CSSProperties = {
    transform: vertical ? `translateY(${offset}px)` : `translateX(${offset}px)`,
    opacity: entering
      ? interpolate(p, [0, 0.45], [0, 1], clamp)
      : interpolate(p, [0, 0.6], [1, 0], clamp),
  };
  return <AbsoluteFill style={style}>{children}</AbsoluteFill>;
}

type Panel = { color: string; vertical: boolean } & Record<string, unknown>;

/**
 * A solid panel in the look's accent sweeps across, covering the outgoing
 * scene, then uncovers the incoming one from the same side.
 */
function PanelWipe({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps,
}: TransitionPresentationComponentProps<Panel>) {
  const { color, vertical } = passedProps;
  const entering = presentationDirection === "entering";
  // The outgoing scene stays whole while the panel covers it; the incoming one appears when uncovered.
  const covered = interpolate(p, [0, 0.5], [0, 100], clamp);
  const uncovered = interpolate(p, [0.5, 1], [0, 100], clamp);
  const panel: CSSProperties = vertical
    ? { left: 0, right: 0, top: `${uncovered}%`, height: `${covered - uncovered}%` }
    : { top: 0, bottom: 0, left: `${uncovered}%`, width: `${covered - uncovered}%` };
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: entering ? (p >= 0.5 ? 1 : 0) : p < 0.5 ? 1 : 0 }}>
        {children}
      </AbsoluteFill>
      {entering && <div style={{ position: "absolute", background: color, ...panel }} />}
    </AbsoluteFill>
  );
}

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** The overlap a transition takes, in frames, kept short of both scenes it joins. */
export function transitionFrames(
  kind: SceneTransition,
  tokens: DesignTokens,
  fps: number,
  before: number,
  after: number,
): number {
  if (kind === "cut") return 0;
  const wanted = Math.round(
    msToFrames(tokens.motion.transitionMs * (kind === "wipe" ? 1.4 : 1), fps),
  );
  return Math.max(0, Math.min(wanted, Math.floor(before * 0.4), Math.floor(after * 0.4)));
}

/** The presentation and timing for a transition in a look. */
export function presentationFor(
  kind: Exclude<SceneTransition, "cut">,
  tokens: DesignTokens,
  width: number,
  height: number,
  durationInFrames: number,
): {
  presentation: TransitionPresentation<Record<string, unknown>>;
  timing: ReturnType<typeof linearTiming>;
} {
  // Paper looks turn like pages, from below; screen looks push sideways.
  const vertical = tokens.look.background === "paper";
  const timing = linearTiming({
    durationInFrames,
    easing: kind === "wipe" ? Easing.inOut((t) => Easing.cubic(t)) : lookEasing(tokens.motion),
  });
  if (kind === "fade") return { presentation: fade(), timing };
  if (kind === "slide")
    return {
      presentation: {
        component: PushPresentation,
        props: { travel: (vertical ? height : width) * 0.16, vertical },
      } as unknown as TransitionPresentation<Record<string, unknown>>,
      timing,
    };
  return {
    presentation: {
      component: PanelWipe,
      props: { color: tokens.colors.accent, vertical },
    } as unknown as TransitionPresentation<Record<string, unknown>>,
    timing,
  };
}
