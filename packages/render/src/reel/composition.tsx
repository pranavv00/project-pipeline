import { useCurrentFrame, useVideoConfig } from "remotion";
import {
  EditPlan,
  NORMALISED_FORMAT,
  RENDER_SIZES,
  type AspectRatio,
  type LookId,
} from "@studio/core";
import { CollageReel } from "./collage";
import { ChatReel } from "./chat";
import { DataReel } from "./data";
import { ExplainerReel } from "./explainer";
import { KineticReel } from "./kinetic";
import { MarkerReel } from "./marker";
import { TapeReel } from "./tape";
import { YellowReel } from "./yellow";
import { EditorialReel } from "./editorial";
import { MinimalReel } from "./minimal";

/** Composition id registered in `Root.tsx`. */
export const REEL_COMPOSITION_ID = "Reel";

/** Looks implemented by the reel kit so far. */
export const IMPLEMENTED_REEL_LOOKS = [
  "minimal",
  "editorial",
  "collage",
  "data",
  "explainer",
  "yellow",
  "kinetic",
  "tape",
  "chat",
  "marker",
] as const satisfies readonly LookId[];

export interface ReelProps extends Record<string, unknown> {
  plan: EditPlan;
  aspect: AspectRatio;
  /** Asset path relative to the bundle's `public/` directory (passed to `staticFile`). */
  cutSrc: string;
}

/** One entry per beat, matching the frame-check and reviewer shape (`sceneId` = beat id). */
export interface BeatScene {
  sceneId: string;
  startMs: number;
  endMs: number;
}

/** Returns total frame count for a reel at the normalised 30 fps rate. */
export function reelDurationInFrames(
  plan: Pick<EditPlan, "cut">,
  fps: number = NORMALISED_FORMAT.fps,
): number {
  return Math.max(1, Math.round((plan.cut.cutDurationMs * fps) / 1000));
}

/** Returns one tiling `{ sceneId, startMs, endMs }` entry per beat in the plan. */
export function beatScenes(plan: Pick<EditPlan, "beats" | "transcript" | "cut">): BeatScene[] {
  const words = plan.transcript.words;
  const starts = plan.beats.map((beat, i) => (i === 0 ? 0 : words[beat.words.first]!.cutStartMs));
  return plan.beats.map((beat, i) => ({
    sceneId: beat.id,
    startMs: starts[i]!,
    endMs: i === plan.beats.length - 1 ? plan.cut.cutDurationMs : starts[i + 1]!,
  }));
}

/** Converts a beat's `[startMs, endMs]` into inclusive `[from, end]` output frame indices. */
export function beatFrameRange(
  scene: BeatScene,
  fps: number,
  totalFrames: number,
): [number, number] {
  const from = Math.max(0, Math.min(totalFrames - 1, Math.round((scene.startMs * fps) / 1000)));
  const exclusiveEnd = Math.max(
    from + 1,
    Math.min(totalFrames, Math.round((scene.endMs * fps) / 1000)),
  );
  return [from, exclusiveEnd - 1];
}

/**
 * Remotion composition rendering a validated `EditPlan` over its local cut file
 * (muted; audio mixing happens afterwards). Reads the plan and decides nothing.
 */
export function ReelComposition(props: ReelProps) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const plan = EditPlan.parse(props.plan);
  const viewProps = {
    plan,
    aspect: props.aspect,
    cutSrc: props.cutSrc,
    frame,
    fps,
    width,
    height,
  };
  switch (plan.look.id) {
    case "minimal":
      return <MinimalReel {...viewProps} />;
    case "collage":
      return <CollageReel {...viewProps} />;
    case "editorial":
      return <EditorialReel {...viewProps} />;
    case "data":
      return <DataReel {...viewProps} />;
    case "explainer":
      return <ExplainerReel {...viewProps} />;
    case "yellow":
      return <YellowReel {...viewProps} />;
    case "kinetic":
      return <KineticReel {...viewProps} />;
    case "tape":
      return <TapeReel {...viewProps} />;
    case "chat":
      return <ChatReel {...viewProps} />;
    case "marker":
      return <MarkerReel {...viewProps} />;
  }
}

/** Metadata calculation for `Root.tsx` (`https://www.remotion.dev/docs/calculate-metadata`). */
export function reelMetadata({ props }: { props: ReelProps }) {
  const plan = EditPlan.parse(props.plan);
  if (!plan.aspects.includes(props.aspect)) {
    throw new Error(`edit plan has no layout for aspect ${props.aspect}`);
  }
  const size = RENDER_SIZES[props.aspect];
  return {
    ...size,
    fps: NORMALISED_FORMAT.fps,
    durationInFrames: reelDurationInFrames(plan, NORMALISED_FORMAT.fps),
    props: { ...props, plan },
  };
}
