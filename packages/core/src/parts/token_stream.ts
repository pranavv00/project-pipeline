import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    prompt: text(80),
    steps: z
      .array(
        z.strictObject({
          candidates: z
            .array(z.strictObject({ word: text(14), p: z.number().min(0).max(1) }))
            .min(2)
            .max(5),
          chosen: text(14).describe("One of the candidates"),
        }),
      )
      .min(1)
      .max(6),
    msPerWord: z.int().min(500).max(3000).default(1000),
  })
  .superRefine((p, ctx) => {
    p.steps.forEach((s, i) => {
      if (s.candidates.reduce((sum, c) => sum + c.p, 0) > 1 + 1e-6)
        refuse(ctx, `The probabilities of word ${i + 1} add up to more than 1`, ["steps", i]);
      if (new Set(s.candidates.map((c) => c.word)).size !== s.candidates.length)
        refuse(ctx, "List each candidate once", ["steps", i, "candidates"]);
      if (!s.candidates.some((c) => c.word === s.chosen))
        refuse(ctx, `${s.chosen} is not one of the candidates`, ["steps", i, "chosen"]);
    });
  });
type Props = z.infer<typeof schema>;
/** When each word is chosen and joins the sentence. */
export const tokenTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.steps.length, p.msPerWord, actions, "token", 1200);
export const manifest: Manifest<"token_stream", Props> = {
  id: "token_stream",
  kind: "language",
  note: "Next-word prediction: candidates with probabilities, and the chosen word joining.",
  actions: ["token"],
  cues: (p, a) => tokenTimes(p, a).map((atMs) => ({ name: "tick", atMs })),
  // Just before the last choice, while its candidates are all still up.
  busiestAt: (p, durationMs, a) => Math.min(durationMs - 1, tokenTimes(p, a).at(-1)! - 60),
  needsMs: (p, a) => tokenTimes(p, a).at(-1)! + 1100,
  minMs: 2400,
  maxPerChapter: 2,
};
