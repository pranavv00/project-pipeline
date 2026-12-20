import { Platform, VideoId } from "@studio/core";
import type { Brand, Lesson, LessonClaim } from "@studio/db";
import { z } from "zod";
import { renderNotes, type BrainNote } from "../brain/brain";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRunner } from "../runner/types";
import { describeBrand } from "./shared";

// https://code.claude.com/docs/en/agent-sdk/structured-outputs
// https://zod.dev/api
const PerformanceAnswer = z.strictObject({
  lessons: z
    .array(
      z.strictObject({
        platform: Platform,
        metric: z.enum(["views", "likes", "comments"]),
        direction: z.enum(["grew", "dropped"]),
        videoIds: z.array(VideoId).min(10),
      }),
    )
    .max(3),
});

/** Select specific, evidence-backed observations for the editor, without guessing causes. */
export async function analyzePerformance(
  runner: AgentRunner,
  brand: Brand,
  trends: Lesson[],
  notes: BrainNote[] = [],
): Promise<LessonClaim[]> {
  if (!trends.length) return [];
  const { output } = await runner.run({
    role: "performance_analyst",
    schema: PerformanceAnswer,
    tools: "none",
    scope: { brandId: brand.id },
    system: systemPrompt(
      describeBrand(brand),
      renderNotes(notes),
      "Select up to three useful new lessons for tomorrow's editor. Each statement compares median seven-day counts for the first five and last five videos. Copy its metric, direction, platform and ordered videoIds exactly. Skip redundant observations. Never infer causality.",
    ),
    prompt: dataBlock("measured trends", JSON.stringify(trends)),
    fixtureKey: trends[0]!.videoIds[0]!,
    offline: () => ({
      lessons: trends
        .slice(0, 3)
        .map(({ platform, metric, direction, videoIds }) => ({
          platform,
          metric,
          direction,
          videoIds,
        })),
    }),
  });
  return output.lessons;
}
