import type { ScoreSegment } from "@studio/core/score";
import { masterScore, ScoreEngine, scoreStyles } from "@studio/media";
import { temporary } from "@studio/media/ffmpeg";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Command } from "../command";

function chapter(
  style: ScoreSegment["style"],
  durationMs: number,
  mood: ScoreSegment["mood"],
): ScoreSegment {
  return {
    style,
    mood,
    durationMs,
    sections: [0, 7500, 15000, 22500, 30000, 37500].filter((t) => t < durationMs),
    hits:
      durationMs === 30000
        ? []
        : [{ cue: style === "terminal_pulse" ? "boom" : "bell", atMs: 30000 }],
  };
}

export const scoreDemoCommand: Command = {
  name: "score-demo",
  usage: "score-demo",
  summary: "Render and meter seven original scores and a four-chapter suite.",
  async run({ out }) {
    const dir = ".studio/proofs/score";
    await mkdir(dir, { recursive: true });
    return temporary(async (temp) => {
      const engine = new ScoreEngine();
      async function demo(name: string, segments: ScoreSegment[]) {
        const bus = join(temp, "bus.wav");
        const file = join(dir, name + ".wav");
        await engine.generate({ seed: 1843, segments }, bus);
        const { lufs, truePeakDbtp } = await masterScore(bus, file);
        out(file + "  " + lufs + " LUFS  " + truePeakDbtp + " dBTP");
      }
      for (const style of Object.keys(scoreStyles) as ScoreSegment["style"][])
        await demo(style, [chapter(style, 30000, "neutral")]);
      await demo("chapters", [
        chapter("baroque_pluck", 45000, "wonder"),
        chapter("terminal_pulse", 45000, "tense"),
        chapter("winter_drone", 45000, "sombre"),
        chapter("neural_ambient", 45000, "hopeful"),
      ]);
      return 0;
    });
  },
};
