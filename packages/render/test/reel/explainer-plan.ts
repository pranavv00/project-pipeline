import { EditPlan } from "@studio/core";
import { makeMinimalFixturePlan, makeWordByWordCaptionTrack } from "./fixtures";

/** Synthetic question, icon list, stat and closing line with timed emphasis. */
export function explainerPlan() {
  const plan = makeMinimalFixturePlan();
  return EditPlan.parse({
    ...plan,
    look: { ...plan.look, id: "explainer", reason: "exercise the split panel" },
    captions: makeWordByWordCaptionTrack(),
    decisions: [{ ...plan.decisions[0], choice: "explainer", reason: "exercise the split panel" }],
  });
}
