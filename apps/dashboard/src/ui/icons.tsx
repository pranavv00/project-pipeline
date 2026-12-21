import type { SVGProps } from "react";

/** Monochrome platform marks. They take currentColor so no platform colour competes with a tone. */
export function YouTubeMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="1" y="3" width="14" height="10" rx="3.2" fill="currentColor" opacity="0.92" />
      <path d="M6.6 5.9v4.2L10.2 8 6.6 5.9Z" fill="var(--canvas, #000)" />
    </svg>
  );
}
export function InstagramMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect
        x="1.75"
        y="1.75"
        width="12.5"
        height="12.5"
        rx="3.8"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="8" cy="8" r="2.8" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="11.7" cy="4.3" r="0.9" fill="currentColor" />
    </svg>
  );
}

/** A platform mark with an accessible name. */
export function Platform({
  platform,
  label = true,
}: {
  platform: string;
  /** Speak the platform name to assistive tech; set false when the text says it already. */
  label?: boolean;
}) {
  const name =
    platform === "youtube" ? "YouTube" : platform === "instagram" ? "Instagram" : platform;
  return (
    <span
      className="platform"
      role={label ? "img" : undefined}
      aria-label={label ? name : undefined}
    >
      {platform === "youtube" ? <YouTubeMark /> : <InstagramMark />}
    </span>
  );
}

export const platformName = (platform: string) =>
  platform === "youtube" ? "YouTube" : platform === "instagram" ? "Instagram" : platform;

/** Studio's mark: a frame with a cut corner, flat, in the rail's selected colour. */
export function StudioMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" {...props}>
      <path
        d="M2 4a2 2 0 0 1 2-2h7.5L16 6.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4Z"
        fill="currentColor"
      />
      <path d="M7 6.2v5.6L11.6 9 7 6.2Z" fill="var(--rail, #221c23)" />
    </svg>
  );
}
