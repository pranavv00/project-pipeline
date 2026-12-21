import {
  getAccount,
  getBrand,
  pauseAccount,
  publication,
  publishingPaused,
  quotaUsed,
  recordSpend,
} from "@studio/db";
import { approved, Fault, type Context, type YouTube } from "./contracts";
import { budget, costs } from "./budget";
import { titleScope } from "./vault";

// Instagram's publishing API cannot replace a published caption or cover.
// https://developers.google.com/youtube/terms/developer-policies
/** Apply only the operator's stored, claimed change to the reviewed YouTube publication. */
export async function changeVariant(c: Context, youtube: YouTube, testId: string, phase: 0 | 1) {
  const plan = (
    await c.db.query<{ key: string; kind: "title" | "cover"; value: string }>(
      `
    UPDATE variant_tests t SET attempted_phase=t.phase
    FROM publications p JOIN videos v ON p.video_id=v.id
    WHERE p.id=t.publication_id AND v.brand_id=t.brand_id AND t.id=$1 AND t.mode=$2
      AND t.phase=$3 AND t.claimed_at IS NOT NULL AND t.finished_at IS NULL AND t.attempted_phase<t.phase
    RETURNING p.idempotency_key AS key,t.kind,t.variants->>t.phase AS value`,
      [testId, c.mode, phase],
    )
  ).rows[0];
  if (!plan) throw new Fault("state");
  const p = await publication(c.db, plan.key);
  if (
    !p ||
    p.platform !== "youtube" ||
    p.mode !== c.mode ||
    !p.platform_post_id ||
    p.status !== "confirmed"
  )
    throw new Fault("state");
  const a = await getAccount(c.db, p.account_id);
  const guard = async () => {
    if (
      a.mode !== c.mode ||
      (await getAccount(c.db, a.id)).status !== "active" ||
      (await getBrand(c.db, a.brand_id))?.paused !== false ||
      (await publishingPaused(c.db))
    )
      throw new Fault("paused");
    const pkg = await approved(c.db, p.video_id);
    if (!pkg || pkg.id !== p.package_id) throw new Fault("review");
  };
  await guard();
  if (c.mode === "live" && plan.kind === "title" && !a.scopes.includes(titleScope))
    throw new Fault("account");
  const kind = plan.kind === "title" ? "videos.update" : "thumbnails.set";
  const ledger = budget(c, a);
  if ((await quotaUsed(c.db, ledger, c.clock.now())).units + costs[kind] + 1 > c.units)
    throw new Fault("quota");
  try {
    await youtube.change(a, p.platform_post_id, plan.kind, plan.value, guard);
    await c.db.query(
      `UPDATE variant_tests SET
        first_start=CASE WHEN phase=0 THEN $2 ELSE first_start END,
        second_start=CASE WHEN phase=1 THEN $2 ELSE second_start END
      WHERE id=$1`,
      [testId, c.clock.now()],
    );
    if (c.mode === "dry_run")
      await recordSpend(c.db, ledger, kind, testId + "/" + phase, costs[kind], c.clock.now());
  } catch (error) {
    if (error instanceof Fault && error.kind === "auth")
      await pauseAccount(c.db, a, "YouTube update authorization failed", c.clock.now());
    throw error;
  }
}
