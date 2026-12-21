import { resolve } from "node:path";
import { ffmpeg } from "../ffmpeg/run";

export interface MusicProvider {
  readonly licence: "made in-house";
  generate(durationMs: number, output: string): Promise<void>;
}

/** Original pulsing triad and alternating bass synthesized entirely from oscillators. */
export class SynthMusic implements MusicProvider {
  readonly licence = "made in-house";
  async generate(durationMs: number, output: string) {
    if (!Number.isFinite(durationMs) || durationMs <= 0)
      throw new Error("Music duration must be positive");
    const seconds = durationMs / 1000;
    const fade = Math.min(0.4, seconds / 3);
    const pulse = "(0.55+0.45*cos(4*PI*t))";
    const chord = "(sin(2*PI*220*t)+sin(2*PI*329.63*t)+sin(2*PI*392*t))";
    const bass = "(sin(2*PI*110*t)*(1+cos(PI*t/2))+sin(2*PI*98*t)*(1-cos(PI*t/2)))";
    const source =
      "aevalsrc=0.05*" + pulse + "*" + chord + "+0.04*" + bass + ":s=48000:d=" + seconds;
    const envelope = "afade=t=in:d=" + fade + ",afade=t=out:st=" + (seconds - fade) + ":d=" + fade;
    await ffmpeg(["-f", "lavfi", "-i", source, "-af", envelope, resolve(output)]);
  }
}

export { renderScore, duckMusic } from "./engine";
export { ScoreEngine, masterScore } from "./mix";
export { scoreStyles } from "./styles";
