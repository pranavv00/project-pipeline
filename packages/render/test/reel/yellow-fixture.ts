import { EditPlan, groupCaptions, LOOKS } from "@studio/core";
import { makeMinimalFixturePlan } from "./fixtures";

/** Four spoken beats with a list page, a counter and a closing punch. */
export function yellowPlan() {
  const plan = makeMinimalFixturePlan();
  return EditPlan.parse({
    ...plan,
    look: { ...plan.look, id: "yellow" },
    captions: groupCaptions(plan.transcript, LOOKS.yellow.captions),
  });
}
