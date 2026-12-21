import { redact } from "@studio/core";
import { failure } from "../pipeline/failure";
import type { FootageActivities, FootageHold, FootageInput, FootageResult } from "./types";

/** Edit a filmed video from its state to rendered, either locally or in a Temporal workflow. */
export async function editFootage(
  acts: FootageActivities,
  input: FootageInput,
): Promise<FootageResult> {
  async function hold({
    reason,
    detail,
    stack,
    service,
  }: Omit<FootageHold, "videoId">): Promise<FootageResult> {
    const request = {
      ...input,
      reason,
      stack,
      service,
      detail: String(redact(detail)).slice(0, 1500),
    };
    await acts.hold(request);
    return { ...request, state: "needs_human" };
  }
  let stage = "Reading the video";
  try {
    const start = await acts.start(input);
    if (start.blocked !== null)
      return hold({ reason: "operator_correction", detail: start.blocked });
    if (start.state === "approved") {
      stage = "Cutting and transcribing";
      const prepared = await acts.prepare({ ...input, checkSensitive: !start.released });
      if (!prepared.ok) return hold(prepared);
    }
    let feedback = start.feedback;
    let revision = feedback === null ? 0 : 1;
    const first = revision;
    let needPlan = start.state !== "planned" || feedback !== null;
    for (;;) {
      const attempt = { ...input, revision, feedback };
      if (needPlan) {
        stage = "Planning the edit";
        const plan = await acts.plan(attempt);
        if (!plan.ok) return hold(plan);
      }
      stage = "Rendering";
      const render = await acts.render(attempt);
      if (!render.ok) return hold(render);
      stage = "Checking frames";
      const check = await acts.check(attempt);
      if (!check.ok) return hold(check);
      if (check.problems.length === 0) {
        stage = "Completing the edit";
        await acts.complete(attempt);
        return { ...input, state: "rendered", files: render.files };
      }
      const detail = check.problems
        .map((p) => p.sceneId + " " + p.issues.map((i) => i.detail).join(", "))
        .join(". ");
      if (revision - first >= 2)
        return hold({
          reason: "stage_failed",
          detail: "Frame check failed after two repairs. " + detail,
        });
      stage = "Returning the plan for repair";
      await acts.replan({ ...attempt, detail });
      revision += 1;
      feedback = detail;
      needPlan = true;
    }
  } catch (error) {
    return hold({ reason: "stage_failed", ...failure(error, stage + " failed after retries.") });
  }
}
