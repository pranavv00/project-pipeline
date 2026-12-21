import type { ComponentType, CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import { linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import type {
  TransitionPresentation,
  TransitionPresentationComponentProps,
} from "@remotion/transitions";
import type { DesignTokens, SceneTransition, Texture } from "@studio/core";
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

type Era = { ground: string; line: string; height: number } & Record<string, unknown>;
type EraProps = TransitionPresentationComponentProps<Era>;

/** The next page swings down over the last one from its bound edge. */
function PageTurn({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps,
}: EraProps) {
  if (presentationDirection === "exiting")
    return (
      <AbsoluteFill style={{ opacity: interpolate(p, [0.6, 0.75], [1, 0], clamp) }}>
        {children}
      </AbsoluteFill>
    );
  return (
    <AbsoluteFill
      style={{
        transform: `perspective(2600px) rotateY(${(1 - p) * 90}deg)`,
        transformOrigin: "left center",
      }}
    >
      {/* The sheet hides what is under it until it lies flat, then hands back to the shared ground. */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(90deg,#00000040,transparent 12%),${passedProps.ground}`,
          opacity: interpolate(p, [0.8, 1], [1, 0], clamp),
        }}
      />
      {children}
    </AbsoluteFill>
  );
}

/** The film slips one frame in the gate: both pictures roll up past a dark frame line. */
function FrameSlip({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps: { height },
}: EraProps) {
  const entering = presentationDirection === "entering";
  const travel = height * 1.06;
  return (
    <AbsoluteFill style={{ transform: `translateY(${(entering ? 1 - p : -p) * travel}px)` }}>
      {children}
      {entering && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: -height * 0.06,
            height: height * 0.06,
            background: "#0B0B0B",
          }}
        />
      )}
    </AbsoluteFill>
  );
}

/** The tube shuts to a bright line, then opens on the next picture. */
function PowerOn({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps: { line },
}: EraProps) {
  const entering = presentationDirection === "entering";
  const open = entering
    ? interpolate(p, [0.5, 1], [0, 1], clamp)
    : interpolate(p, [0, 0.45], [1, 0], clamp);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `scaleY(${open})`, opacity: open > 0 ? 1 : 0 }}>
        {children}
      </AbsoluteFill>
      {entering && (
        <div
          style={{
            position: "absolute",
            left: `${50 - 50 * lineWidth(p)}%`,
            width: `${100 * lineWidth(p)}%`,
            top: "calc(50% - 2px)",
            height: 4,
            background: line,
          }}
        />
      )}
    </AbsoluteFill>
  );
}
const lineWidth = (p: number) => interpolate(p, [0.2, 0.45, 0.55, 0.8], [0, 1, 1, 0], clamp);

// The order the bands of a glitch change over, out of step so no edge sweeps the frame.
const BANDS = [3, 0, 5, 2, 7, 4, 1, 6];

/** The picture changes over in displaced bands. Each band changes once, so nothing strobes. */
function Glitch({ children, presentationDirection, presentationProgress: p }: EraProps) {
  const entering = presentationDirection === "entering";
  const slice = 100 / BANDS.length;
  const shown = BANDS.flatMap((order, i) =>
    p >= (order + 1) / (BANDS.length + 1) === entering ? [i] : [],
  );
  // Walk down the left edge, stepping out to the right around each band that shows.
  const points = shown.flatMap((i) => [
    `0% ${i * slice}%`,
    `100% ${i * slice}%`,
    `100% ${(i + 1) * slice}%`,
    `0% ${(i + 1) * slice}%`,
  ]);
  const shift = Math.sin(p * 9 * Math.PI) * 26 * (1 - p) * (entering ? 1 : -1);
  return (
    <AbsoluteFill
      style={{
        opacity: points.length ? 1 : 0,
        clipPath: points.length ? `polygon(0% 0%,${points.join(",")},0% 100%)` : undefined,
      }}
    >
      <AbsoluteFill style={{ transform: `translateX(${shift}px)` }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
}

/** How each stock changes scene when a scene asks for more than a fade. */
const ERA_TRANSITIONS: Partial<Record<Texture["ground"], ComponentType<EraProps>>> = {
  paper: PageTurn,
  photo: FrameSlip,
  crt: PowerOn,
  glow: Glitch,
};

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
  ground?: Texture["ground"],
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
  const era = ground && ERA_TRANSITIONS[ground];
  if (era)
    return {
      presentation: {
        component: era,
        props: { ground: tokens.colors.background, line: tokens.colors.accent, height },
      } as unknown as TransitionPresentation<Record<string, unknown>>,
      timing,
    };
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
