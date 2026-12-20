import type { LearningScope } from "@studio/db";
import type { Capture, LearningActivities } from "./types";

/** Poll once per tick. All clock, publisher, database and brain access stays in activities. */
export async function learnBrand(acts: LearningActivities, scope: LearningScope) {
  const captures: { publicationId: string; status: Capture }[] = [];
  const blocked = new Set<string>();
  for (const post of await acts.due(scope)) {
    if (blocked.has(post.accountId)) continue;
    const status = await acts.capture({ ...scope, post });
    captures.push({ publicationId: post.publicationId, status });
    if (status === "auth" || status === "quota" || status === "paused") blocked.add(post.accountId);
  }
  const measured = await acts.settle(scope);
  const analysis = await acts.analyze(scope);
  const topics = await acts.syncBrain(scope);
  return { captures, measured, analysis, topics };
}
