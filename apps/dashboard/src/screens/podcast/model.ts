import type { Shot } from "../../podcasts";

/** What the editor does, in the order it reports. Step 0 fetches its models on the first run. */
export const STEPS = [
  "Getting ready",
  "Finding both people",
  "Listening for who speaks",
  "Cutting the film",
];

/** "4:07", or "1:02:07" past an hour. */
export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const minutes = Math.floor(s / 60) % 60;
  return s >= 3600
    ? `${Math.floor(s / 3600)}:${two(minutes)}:${two(s % 60)}`
    : `${minutes}:${two(s % 60)}`;
}

export const seatName = (view: Shot["view"]) =>
  view === "wide" ? "both people" : view === 0 ? "Left" : "Right";

/** Whole percentages that add up to 100. */
export function shares(talkMs: number[]) {
  const all = talkMs.reduce((a, b) => a + b, 0);
  if (!all) return talkMs.map(() => 0);
  const first = talkMs.slice(0, -1).map((ms) => Math.round((ms / all) * 100));
  return [...first, 100 - first.reduce((a, b) => a + b, 0)];
}

/** The cuts as one background: each shot a block in the colour of whoever it shows. */
export function strip(shots: Shot[], durationMs: number) {
  const at = (ms: number) => ((ms / durationMs) * 100).toFixed(3) + "%";
  const blocks = shots.map(
    ({ view, startMs, endMs }) => `var(--seat-${view}) ${at(startMs)} ${at(endMs)}`,
  );
  return `linear-gradient(to right, ${blocks.join(", ")})`;
}
