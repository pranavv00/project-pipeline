import type { ReactElement } from "react";
import { Icon, ICONS, type IconName } from "../remotion/icons";

export interface ReelIconProps {
  /** Icon slug from `Beat.concepts[].icon`. */
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Frame-driven draw-on progress in [0, 1]. */
  drawProgress?: number;
}

/** Draws one shared kit icon by name; unknown names draw nothing. */
export function ReelIcon({
  name,
  size = 120,
  color = "#ffffff",
  strokeWidth = 2,
  drawProgress = 1,
}: ReelIconProps): ReactElement | null {
  if (!Object.hasOwn(ICONS, name)) return null;
  const clamped = Math.max(0, Math.min(1, drawProgress));
  const drawOn =
    clamped >= 1 ? undefined : { frame: Math.round(clamped * 100), durationFrames: 100 };
  return (
    <span data-reel-icon={name} style={{ display: "inline-flex", width: size, height: size }}>
      <Icon
        name={name as IconName}
        size={size}
        color={color}
        strokeWidth={strokeWidth}
        drawOn={drawOn}
      />
    </span>
  );
}
