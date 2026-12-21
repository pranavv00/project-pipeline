import { EditPlan, groupCaptions, LOOKS } from "@studio/core";
import { makeMinimalFixturePlan } from "./fixtures";

/** Four beats with the data look's actual word grouping and a held final caption. */
export function dataPlan() {
  const plan = makeMinimalFixturePlan();
  return EditPlan.parse({
    ...plan,
    look: { ...plan.look, id: "data" },
    camera: [],
    captions: groupCaptions(plan.transcript, LOOKS.data.captions),
  });
}
