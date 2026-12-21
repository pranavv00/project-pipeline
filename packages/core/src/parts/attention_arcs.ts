import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { isAttention } from "../sim/attention";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    words: z.array(text(12)).min(3).max(10),
    queries: z
      .array(
        z.strictObject({
          word: z.int().min(0).max(9).describe("Which word is looking, from 0"),
          weights: z.array(z.number().min(0).max(1)),
        }),
      )
      .min(1)
      .max(10),
    msPerQuery: z.int().min(500).max(3000).default(1000),
  })
  .superRefine((p, ctx) => {
    if (p.words.join("").length > 60) refuse(ctx, "Keep the sentence to 60 letters", ["words"]);
    p.queries.forEach((q, i) => {
      if (q.word >= p.words.length) refuse(ctx, "Look from a word that is there", ["queries", i]);
      else if (q.weights.length !== p.words.length)
        refuse(ctx, `Give ${p.words[q.word]} one weight for each word`, ["queries", i]);
      else if (!isAttention(q.weights))
        refuse(ctx, `The weights of ${p.words[q.word]} must sum to 1`, ["queries", i, "weights"]);
    });
  });
type Props = z.infer<typeof schema>;
export const queryTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.queries.length, p.msPerQuery, actions, "query", 700);
export const manifest: Manifest<"attention_arcs", Props> = {
  id: "attention_arcs",
  kind: "language",
  note: "Arcs from one word to the others, as strong as the given attention weights.",
  actions: ["query"],
  cues: (p, a) => queryTimes(p, a).map((atMs) => ({ name: "ping", atMs })),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, queryTimes(p, a).at(-1)! + 300),
  needsMs: (p, a) => queryTimes(p, a).at(-1)! + p.msPerQuery + 300,
  minMs: 2400,
  maxPerChapter: 2,
};
