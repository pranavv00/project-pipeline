import {
  AgentOutputError,
  DEFAULT_BRAIN_DIR,
  OverBudgetError,
  analyzePerformance,
  notesForRole,
} from "@studio/agents";
import type { BrandId } from "@studio/core";
import {
  acceptLesson,
  applyVideoEvent,
  duePosts,
  getAccount,
  getBrand,
  observations,
  pauseAccount,
  performanceTrends,
  raiseAlert,
  readyToMeasure,
  saveMetric,
  type LearningScope,
  type LessonClaim,
} from "@studio/db";
import type { Runtime } from "../runtime";
import { withRetries } from "../local";
import { syncLearningNotes } from "./brain";
import { finishExperiment } from "./experiments";
import type { Analysis, LearningActivities, StatsReader } from "./types";
import { learnBrand } from "./orchestration";

/** Bind a mode-specific publisher and Studio runtime to the deterministic learning workflow. */
export function createLearningActivities(
  rt: Runtime,
  publisher: StatsReader,
  root = DEFAULT_BRAIN_DIR,
): LearningActivities {
  const { db, clock } = rt;
  function validate(scope: LearningScope) {
    if (scope.mode !== publisher.mode || scope.mode !== rt.config.publishMode)
      throw new Error("Learning mode mismatch");
  }
  async function brandFor(scope: LearningScope) {
    validate(scope);
    const brand = await getBrand(db, scope.brandId);
    if (!brand) throw new Error("Unknown learning brand");
    return brand;
  }
  return {
    async due(scope) {
      validate(scope);
      return duePosts(db, scope, clock.now());
    },
    async capture(input) {
      validate(input);
      const { post } = input;
      const due = await duePosts(db, input, clock.now(), post.publicationId);
      if (
        !due.some(
          (p) =>
            p.publicationId === post.publicationId &&
            p.checkpoint === post.checkpoint &&
            p.accountId === post.accountId &&
            p.postId === post.postId,
        )
      )
        return "skipped";
      const account = await getAccount(db, post.accountId);
      if (account.status !== "active") return "paused";
      try {
        const stats = await publisher.stats(post.accountId, post.postId);
        return await saveMetric(db, input, post, stats, clock.now());
      } catch (error) {
        const kind = error instanceof Error && "kind" in error ? error.kind : null;
        if (kind === "auth")
          await pauseAccount(db, account, "Stats authorization failed", clock.now());
        if (kind === "auth" || kind === "quota" || kind === "paused") return kind;
        throw error;
      }
    },
    async settle(scope) {
      validate(scope);
      const measured = [];
      for (const id of await readyToMeasure(db, scope)) {
        const result = await applyVideoEvent(
          db,
          id,
          { type: "metrics_collected" },
          { actor: "performance_analyst", at: clock.now(), idempotencyKey: "learning:7d" },
        );
        if (result.applied) measured.push(id);
      }
      await finishExperiment(db, scope, clock.now());
      return measured;
    },
    async analyze(scope) {
      const brand = await brandFor(scope);
      const trends = performanceTrends(await observations(db, scope, "7d"));
      const outcome: Analysis = { accepted: 0, refused: 0, stopped: null };
      if (!trends.length) return outcome;
      // Prefix fixture runs (including empty runs with no recording) so they never block a later live run.
      const batch =
        (rt.agents.mode === "fixture" ? "fixture:" : "") +
        JSON.stringify(trends.map((t) => [t.platform, t.metric, t.videoIds]));
      // A budget stop expires with the runner's UTC daily allowance.
      const budgetKey = batch + "/" + clock.now().toISOString().slice(0, 10);
      const key = [scope.brandId, scope.mode, batch, budgetKey];
      const previous = await db.query<{ outcome: Analysis }>(
        "SELECT outcome FROM performance_runs WHERE brand_id=$1 AND mode=$2 AND batch IN ($3,$4) ORDER BY batch=$3 DESC LIMIT 1",
        key,
      );
      if (previous.rows[0]) return previous.rows[0].outcome;
      const notes = await notesForRole("performance_analyst", brand.slug, root);
      let claims: LessonClaim[] = [];
      try {
        claims = await analyzePerformance(
          rt.agents,
          brand,
          trends,
          scope.mode === "live"
            ? notes
            : notes.filter((n) => !n.id.endsWith("/lessons") && !n.id.endsWith("/topics-covered")),
        );
      } catch (error) {
        if (error instanceof OverBudgetError) outcome.stopped = "over_budget";
        else if (error instanceof AgentOutputError) outcome.stopped = "invalid_output";
        else throw error;
        await raiseAlert(db, {
          brandId: scope.brandId,
          level: "warning",
          kind: "learning_stopped",
          message: `Performance analysis stopped (${outcome.stopped})`,
          dedupeKey: `learning:${scope.brandId}:${scope.mode}:${outcome.stopped}`,
          at: clock.now(),
        });
      }
      // Commit the selected lessons and the replay result together. A racing
      // worker that lost the insert must return the winner's decisions.
      return db.transaction(async (tx) => {
        const run = [
          scope.brandId,
          scope.mode,
          outcome.stopped === "over_budget" ? budgetKey : batch,
        ];
        const inserted = await tx.query(
          "INSERT INTO performance_runs(brand_id,mode,batch,outcome) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING",
          [...run, JSON.stringify(outcome)],
        );
        if (!inserted.rowCount) {
          const existing = await tx.query<{ outcome: Analysis }>(
            "SELECT outcome FROM performance_runs WHERE brand_id=$1 AND mode=$2 AND batch=$3",
            run,
          );
          return existing.rows[0]!.outcome;
        }
        const accepted = new Set<string>();
        for (const claim of claims) {
          const result = await acceptLesson(tx, scope, claim, clock.now());
          if (result.ok) accepted.add(result.lesson.statement);
          else outcome.refused++;
        }
        outcome.accepted = accepted.size;
        await tx.query(
          "UPDATE performance_runs SET outcome=$4::jsonb WHERE brand_id=$1 AND mode=$2 AND batch=$3",
          [...run, JSON.stringify(outcome)],
        );
        return outcome;
      });
    },
    async syncBrain(scope) {
      return syncLearningNotes(db, await brandFor(scope), scope.mode, root, clock.now());
    },
  };
}

/** Local equivalent of a periodic worker tick using the publisher's stats-only interface. */
export async function runLearning(
  rt: Runtime,
  publisher: StatsReader,
  brandId: BrandId,
  root = DEFAULT_BRAIN_DIR,
) {
  return learnBrand(withRetries(createLearningActivities(rt, publisher, root)), {
    brandId,
    mode: rt.config.publishMode,
  });
}
