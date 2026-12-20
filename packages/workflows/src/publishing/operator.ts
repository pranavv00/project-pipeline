import { releaseTargets, type ActiveState, type VideoId } from "@studio/core";
import {
  applyVideoEvent,
  getLatestArtifact,
  getVideoPosition,
  hasReviewOfCurrentPackage,
  listReviews,
  queueTransaction,
  saveReview,
  type Db,
  type Queryable,
} from "@studio/db";
import { DeliveryPackage } from "../../../publisher/src/index";

async function reviewEvidence(db: Queryable, id: VideoId) {
  const pkg = await getLatestArtifact(db, id, "package");
  if (!pkg || !(await hasReviewOfCurrentPackage(db, id))) return false;
  const delivery = DeliveryPackage.safeParse(pkg.content);
  if (delivery.success) {
    for (const ref of Object.values(delivery.data.renders)) {
      if ((await getLatestArtifact(db, id, "render", ref.aspect))?.id !== ref.id) return false;
    }
  }
  return true;
}

/** List only actions supported by the state machine and current review evidence. */
export async function operatorActions(db: Queryable, id: VideoId) {
  const pos = await getVideoPosition(db, id);
  if (pos.state !== "needs_human") throw new Error("Video is not in needs_human");
  const targets = releaseTargets(pos);
  const canReview =
    pos.reviewOnFile && pos.holdReason !== "reviewer_unavailable" && (await reviewEvidence(db, id));
  const approve: ActiveState | null =
    pos.heldFrom === "candidate"
      ? "approved"
      : pos.heldFrom === "packaged" && canReview
        ? "reviewed"
        : null;
  return {
    approve,
    targets: targets.filter((t) => (t !== "reviewed" && t !== "scheduled") || canReview),
  };
}

type Decision =
  { type: "approve" } | { type: "reject"; reason: string } | { type: "release"; to: ActiveState };

/** Lock the package while saving an operator sign-off and its matching state event. */
export function decideVideo(db: Db, id: VideoId, decision: Decision, at: Date) {
  return queueTransaction(db, async (tx) => {
    // saveArtifact takes the same lock. https://www.postgresql.org/docs/current/sql-select.html
    await tx.query("SELECT id FROM videos WHERE id=$1 FOR UPDATE", [id]);
    const actions = await operatorActions(tx, id);
    const options = { actor: "operator", at };
    if (decision.type === "reject") {
      if (!decision.reason.trim()) throw new Error("A reason is required");
      return applyVideoEvent(tx, id, { type: "rejected" }, { ...options, detail: decision.reason });
    }
    const to = decision.type === "approve" ? actions.approve : decision.to;
    if (!to || !actions.targets.includes(to))
      throw new Error("Release unavailable. Check the current review and inbox targets.");
    if (to === "reviewed" && actions.approve === "reviewed") {
      const reviews = await listReviews(tx, id);
      const pkg = await getLatestArtifact(tx, id, "package");
      const evidence = reviews.findLast((r) => r.packageArtifactId === pkg?.id)!;
      const saved = await saveReview(tx, {
        videoId: id,
        attempt: reviews.at(-1)!.attempt + 1,
        packageArtifactId: evidence.packageArtifactId,
        scores: evidence.scores,
        reviewer: "operator",
        summary: "Operator approved review " + evidence.attempt,
        verdict: "pass",
        at,
      });
      if (!saved) throw new Error("Review changed. Read the latest review before approval.");
    }
    // Releasing a visibility hold permits another read, never another upload.
    if (to === "scheduled") {
      await tx.query(
        `UPDATE publications SET status='published',status_reason=NULL,check_at=$2,updated_at=$2
         WHERE video_id=$1 AND status='held' AND status_reason='unconfirmed'
           AND platform_post_id IS NOT NULL`,
        [id, at],
      );
    }
    // Rework may free unsent reservations. Never recycle an ambiguous or accepted key.
    await tx.query(
      `UPDATE publications SET status=$2, status_reason=NULL,container_id=NULL,check_at=NULL,updated_at=$3
      WHERE video_id=$1 AND status='held' AND platform_post_id IS NULL AND status_reason <> 'unknown'`,
      [id, to === "scheduled" ? "scheduled" : "cancelled", at],
    );
    return applyVideoEvent(tx, id, { type: "human_released", to }, options);
  });
}
