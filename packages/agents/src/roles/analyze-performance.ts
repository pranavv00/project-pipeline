import { Platform } from "@studio/core";
import type { Brand, Lesson, LessonClaim } from "@studio/db";
import { z } from "zod";
import { renderNotes, type BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import { AgentUnavailableError, type AgentRunner } from "../runner/types";
import { describeBrand } from "./shared";

// https://code.claude.com/docs/en/agent-sdk/structured-outputs
// https://zod.dev/api
// The agent picks trends by number and echoes their labels. Code copies the
// video ids from the measured evidence, so an answer cannot cite other videos,
// and a recording replays for the same evidence whatever the video ids are.
export const PerformanceAnswer = z.strictObject({
  lessons: z
    .array(
      z.strictObject({
        trend: z.int().min(1),
        platform: Platform,
        metric: z.enum(["views", "likes", "comments"]),
        direction: z.enum(["grew", "dropped"]),
      }),
    )
    .max(3),
});
export type PerformanceAnswer = z.infer<typeof PerformanceAnswer>;

/** The recording name for a set of trends. It uses the statements, not the video ids. */
export function performanceFixtureKey(trends: readonly Lesson[]): string {
  return fixtureKeyFor("performance " + trends.map((t) => t.statement).join(" | "));
}

/**
 * Select specific, evidence-backed observations for the editor, without
 * guessing causes. Offline, with no recording, there is no lesson: nothing is
 * invented to stand in for the analyst.
 */
export async function analyzePerformance(
  runner: AgentRunner,
  brand: Brand,
  trends: Lesson[],
  notes: BrainNote[] = [],
): Promise<LessonClaim[]> {
  if (!trends.length) return [];
  const evidence = trends.map(({ platform, metric, direction, statement }, i) => ({
    trend: i + 1,
    platform,
    metric,
    direction,
    statement,
  }));
  let answer: PerformanceAnswer;
  try {
    ({ output: answer } = await runner.run({
      role: "performance_analyst",
      schema: PerformanceAnswer,
      tools: "none",
      scope: { brandId: brand.id },
      system: systemPrompt(
        describeBrand(brand),
        renderNotes(notes),
        "Select up to three useful new lessons for tomorrow's editor. Each numbered trend compares median seven-day counts for the first five and last five videos. Give the trend's number and copy its platform, metric and direction exactly. Skip redundant observations. Never infer causality.",
      ),
      prompt: dataBlock("measured trends", JSON.stringify(evidence)),
      fixtureKey: performanceFixtureKey(trends),
      check: ({ lessons }) => {
        for (const pick of lessons) {
          const trend = trends[pick.trend - 1];
          if (
            !trend ||
            trend.platform !== pick.platform ||
            trend.metric !== pick.metric ||
            trend.direction !== pick.direction
          )
            return `Trend ${pick.trend} does not match the measured trends. Copy its number, platform, metric and direction.`;
        }
        if (new Set(lessons.map((l) => l.trend)).size !== lessons.length)
          return "Pick each trend at most once.";
        return undefined;
      },
    }));
  } catch (error) {
    // Offline there is no analyst to wait for, so a missing recording means no lesson.
    if (runner.mode === "fixture" && error instanceof AgentUnavailableError) return [];
    throw error;
  }
  return answer.lessons.map((pick) => {
    const { platform, metric, direction, videoIds } = trends[pick.trend - 1]!;
    return { platform, metric, direction, videoIds: [...videoIds] };
  });
}
