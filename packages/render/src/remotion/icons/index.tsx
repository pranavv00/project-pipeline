import { ICONS, type IconName } from "./data";

export { ICONS, type IconName } from "./data";
export { CONCEPT_ICONS, iconForConcept, type IconConcept } from "./concepts";

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  /** In 24-unit grid coordinates. */
  strokeWidth?: number;
  /** Frame relative to the triggering word. Omit for a complete icon. */
  drawOn?: { frame: number; durationFrames: number };
}

/** Draw one kit icon, optionally tracing its strokes in parallel from the cue frame. */
export function Icon({ name, size = 56, color = "#141414", strokeWidth = 2, drawOn }: IconProps) {
  const { viewBox, paths } = Object.hasOwn(ICONS, name) ? ICONS[name] : ICONS.star;
  const progress = drawOn ? Math.min(1, drawOn.frame / Math.max(1, drawOn.durationFrames)) : 1;
  // Normalize each path so the same dash reveals long outlines and short details.
  // https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/pathLength
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {progress > 0 && paths.map((d) => (
        <path
          key={d}
          d={d}
          pathLength={1}
          strokeDasharray={progress < 1 ? 1 : undefined}
          strokeDashoffset={progress < 1 ? 1 - progress : undefined}
        />
      ))}
    </svg>
  );
}
