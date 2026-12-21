import { EditPlan, LOOKS, groupCaptions } from "@studio/core";
import { makeMinimalFixturePlan } from "./fixtures";

/** Eight seconds of planned questions, list cards, a figure and a closing statement. */
export function collagePlan() {
  const plan = makeMinimalFixturePlan();
  return EditPlan.parse({
    ...plan,
    look: { ...plan.look, id: "collage", reason: "paper collage fixture" },
    captions: groupCaptions(plan.transcript, LOOKS.collage.captions),
    decisions: [{ ...plan.decisions[0], choice: "collage", reason: "paper collage fixture" }],
  });
}
