import { failure } from "../pipeline/failure";
import { redact } from "@studio/core";
import type {
  ProductionActivities,
  ProductionInput,
  ProductionResult,
  Problem,
  Hold,
} from "./types";

/** Run with retrying activity proxies, either locally or in a Temporal workflow. */
export async function produceVideo(
  acts: ProductionActivities,
  input: ProductionInput,
): Promise<ProductionResult> {
  async function hold({
    reason,
    detail,
    stack,
    service,
  }: Omit<Hold, "videoId">): Promise<ProductionResult> {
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
  let stage = "Writing the script";
  try {
    const script = await acts.write(input);
    if (!script.ok) return hold(script);
    let problems: Problem[] = [];
    for (let revision = 0; ; revision++) {
      const attempt = { ...input, revision };
      stage = "Planning scenes";
      const plan = await acts.plan({ ...attempt, problems });
      if (!plan.ok) return hold(plan);
      if (revision === 0) {
        stage = "Voicing the script";
        const voice = await acts.voice(input);
        if (!voice.ok) return hold(voice);
      }
      stage = "Rendering";
      const render = await acts.render(attempt);
      if (!render.ok) return hold(render);
      stage = "Checking frames";
      const check = await acts.check(attempt);
      if (!check.ok) return hold(check);
      problems = check.problems;
      if (!problems.length) {
        stage = "Completing production";
        await acts.complete(attempt);
        return { ...input, state: "rendered", files: render.files };
      }
      const detail = problems
        .map((p) => p.sceneId + " " + p.issues.map((i) => i.detail).join(", "))
        .join(". ");
      if (revision >= 2)
        return hold({
          reason: "stage_failed",
          detail: "Frame check failed after two repairs. " + detail,
        });
      stage = "Returning scenes for repair";
      await acts.replan({ ...attempt, detail });
    }
  } catch (error) {
    return hold({ reason: "stage_failed", ...failure(error, stage + " failed after retries.") });
  }
}
