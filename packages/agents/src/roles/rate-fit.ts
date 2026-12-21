import { detectSensitive, words, type FitRating, type SourceItem } from "@studio/core";
import type { Brand } from "@studio/db";
import { z } from "zod";
import type { BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { systemPrompt } from "../runner/prompt";
import type { AgentRunner } from "../runner/types";
import type { RateFit } from "../scout/types";
import {
  clamp,
  describeBrand,
  describeItem,
  mapLimit,
  matchBannedTopic,
  roleNotes,
} from "./shared";

/**
 * The scout's fit rating. One request per candidate, so each recording is
 * keyed by the candidate's source item id and a batch never depends on which
 * other items came in the same poll.
 */
export const FitAnswer = z.object({
  fit: z.number().min(0).max(10),
  reason: z.string().min(1).max(400),
});
export type FitAnswer = z.infer<typeof FitAnswer>;

const TASK = `Your task: rate how well one candidate topic fits this brand, from 0 to 10.

- 9 or 10: squarely in the niche, and the audience would seek it out.
- 7 or 8: in the niche, worth a video if the signal is strong.
- 4 to 6: adjacent; only with an angle the brand's audience cares about.
- 0 to 3: off-brand, or a banned topic.

Judge the topic, not the source's popularity: other signals measure that. Give the reason in one or two plain sentences that name what fits or what does not.`;

export function rateFit(
  runner: AgentRunner,
  options: { notes?: readonly BrainNote[]; concurrency?: number } = {},
): RateFit {
  return async (brand, candidates) =>
    mapLimit(
      candidates,
      options.concurrency ?? 4,
      async ({ candidateId, item }): Promise<FitRating> => {
        const { output } = await runner.run({
          role: "scout",
          schema: FitAnswer,
          system: systemPrompt(describeBrand(brand), roleNotes(options.notes ?? []), TASK),
          prompt: `Rate this candidate.\n\n${describeItem(item)}`,
          tools: "none",
          scope: { brandId: brand.id },
          fixtureKey: fixtureKeyFor(item.sourceItemId),
          offline: () => offlineFit(brand, item),
        });
        return { candidateId, fit: output.fit, reason: output.reason };
      },
    );
}

// Words that mark a story as the demo niche's kind of tech news. Used only offline.
const TECH = new Set(
  "ai model models llm gpt api apis sdk developer developers programming code coding open source opensource github cloud server servers gpu gpus chip chips cpu arm nvidia linux android ios app apps browser security breach vulnerability outage startup launch launches price pricing benchmark python rust javascript typescript kubernetes database inference agent agents robot data privacy regulation phone smartphone laptop".split(
    " ",
  ),
);
const INDIA =
  /\b(india|indian|bengaluru|bangalore|mumbai|delhi|pune|hyderabad|upi|aadhaar|rupees?|crore|lakh)\b|₹/i;

/** A deterministic fit for any item: banned topics score 0, tech-news words raise it. */
export function offlineFit(brand: Brand, item: SourceItem): FitAnswer {
  const text = [item.title, item.summary].filter(Boolean).join("\n");
  const banned = matchBannedTopic([text], brand.profile.bannedTopics);
  if (banned) return { fit: 0, reason: `Touches the brand's banned topic "${banned}".` };

  const nicheWords = new Set(words(`${brand.profile.niche} ${brand.profile.audience}`));
  const hits = [...new Set(words(text))].filter(
    (w) => TECH.has(w) || (nicheWords.has(w) && w.length > 3),
  );
  const india = INDIA.test(text);
  let fit = clamp(2 + hits.length * 1.5 + (india ? 1 : 0), 0, 9);
  const parts = [
    hits.length
      ? `Tech-news story (${hits.slice(0, 4).join(", ")}).`
      : "Little here ties it to tech news.",
  ];
  if (india) parts.push("Has an India angle.");
  const sensitive = detectSensitive(text);
  if (sensitive.length) {
    fit = Math.min(fit, 6);
    parts.push(`Sensitive (${sensitive.join(", ")}), so it needs the operator.`);
  }
  return { fit: Math.round(fit * 10) / 10, reason: parts.join(" ") };
}
