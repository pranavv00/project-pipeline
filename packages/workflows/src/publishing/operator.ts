import { publishingProject } from "@studio/publisher";
import { resumable } from "@studio/publisher/policy";
import {
  releaseTargets,
  type Platform,
  type HoldReason,
  type PublishMode,
  type ActiveState,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  getLatestArtifact,
  getVideo,
  publication,
  getAccount,
  publishingPaused,
  publishingMode,
  getVideoPosition,
  hasReviewOfCurrentPackage,
  listReviews,
  queueTransaction,
  saveReview,
  type Db,
  type Queryable,
  type Publication,
} from "@studio/db";

/** List only actions supported by the state machine and current review evidence. */
export async function operatorActions(
  db: Queryable,
  id: VideoId,
  mode: PublishMode = publishingMode(),
) {
  const pos = await getVideoPosition(db, id);
  if (pos.state !== "needs_human") throw new Error("Video is not in needs_human");
  const targets = releaseTargets(pos);
  const canReview =
    pos.reviewOnFile &&
    pos.holdReason !== "reviewer_unavailable" &&
    pos.holdReason !== "reviewer_unsure" &&
    (await hasReviewOfCurrentPackage(db, id, { passing: true, mode }));
  const approve: ActiveState | null =
    // A clip held for a correction needs new words or a new clip, not a yes.
    pos.heldFrom === "candidate" && pos.holdReason !== "operator_correction"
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
  | { type: "approve" }
  | { type: "reject"; reason: string }
  | { type: "release"; to: ActiveState; note?: string };

/** Lock the package while saving an operator sign-off and its matching state event. */
export function decideVideo(
  db: Db,
  id: VideoId,
  decision: Decision,
  at: Date,
  mode: PublishMode = publishingMode(),
) {
  return queueTransaction(db, async (tx) => {
    // saveArtifact takes the same lock. https://www.postgresql.org/docs/current/sql-select.html
    const { rows } = await tx.query<{ hold_reason: HoldReason | null }>(
      "SELECT hold_reason FROM videos WHERE id=$1 FOR UPDATE",
      [id],
    );
    const actions = await operatorActions(tx, id, mode);
    const options = { actor: "operator", at };
    if (decision.type === "reject") {
      if (!decision.reason.trim()) throw new Error("A reason is required");
      return applyVideoEvent(tx, id, { type: "rejected" }, { ...options, detail: decision.reason });
    }
    const to = decision.type === "approve" ? actions.approve : decision.to;
    if (
      rows[0]?.hold_reason === "reviewer_unsure" &&
      (decision.type === "approve" || to === "reviewed")
    )
      throw new Error(
        "Approval refused. The reviewer was unsure. Run the review again, send the video back, or reject it.",
      );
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
        reviewerKind: "operator",
        mode,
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
    // A failed lookup permits another read only. A negative result needs its own release.
    if (to === "scheduled")
      await tx.query(
        `UPDATE publications SET status_reason='unknown', updated_at=$2
         WHERE video_id=$1 AND status='held' AND status_reason='lookup_failed'`,
        [id, at],
      );
    // Rework may free unsent reservations. Never recycle an ambiguous, accepted or privately uploaded key.
    await tx.query(
      `UPDATE publications SET status=$2, status_reason=NULL,container_id=NULL,check_at=NULL,updated_at=$3
      WHERE video_id=$1 AND status='held' AND platform_post_id IS NULL
        AND status_reason NOT IN ('unknown','lookup_failed','unexplained')${to === "scheduled" ? "" : "\n        AND private_id IS NULL"}`,
      [id, to === "scheduled" ? "scheduled" : "cancelled", at],
    );
    const detail = decision.type === "release" ? decision.note?.trim() || undefined : undefined;
    return applyVideoEvent(tx, id, { type: "human_released", to }, { ...options, detail });
  });
}

/** Use the same eligibility check in the inbox and inside the release transaction. */
export async function canReleasePublication(
  db: Queryable,
  p: Publication,
  mode: PublishMode,
  project = publishingProject(),
) {
  if (p.status !== "held") return false;
  const account = await getAccount(db, p.account_id);
  if (
    !resumable(p, account, {
      mode,
      project,
      paused: await publishingPaused(db),
      operator: true,
    })
  )
    return false;
  const video = await getVideo(db, p.video_id);
  return (
    !!video &&
    ["scheduled", "published", "measured"].includes(video.state) &&
    (await hasReviewOfCurrentPackage(db, video.id, { passing: true, mode }))
  );
}

/** Requeue one proven unsent destination, or request a read of an accepted post. */
export function releasePublication(
  db: Db,
  id: VideoId,
  platform: Platform,
  mode: PublishMode,
  at: Date,
  project = publishingProject(),
) {
  return queueTransaction(db, async (tx) => {
    const p = await publication(tx, id + ":" + platform);
    if (!p || !(await canReleasePublication(tx, p, mode, project)))
      throw new Error(
        "Publication is not eligible for release. Check the account, switch and current review.",
      );
    const accepted = !!p.platform_post_id;
    const lookupOnly = p.status_reason === "lookup_failed";
    const result = await tx.query(
      `UPDATE publications SET status=$2,status_reason=$7,
       updated_at=$3, check_at=$4,container_id=NULL
       WHERE id=$1 AND status='held' AND status_reason=$5 AND attempts=$6`,
      [
        p.id,
        lookupOnly ? "held" : accepted ? "published" : "scheduled",
        at,
        accepted ? at : null,
        p.status_reason,
        p.attempts,
        lookupOnly ? "unknown" : null,
      ],
    );
    if (!result.rowCount) throw new Error("Publication changed during release");
  });
}
