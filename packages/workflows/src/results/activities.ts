import { reviewedVariants } from "../../../publisher/src/variants";
import { HOUR, MINUTE, type AccountId } from "@studio/core";
import { getAccount, pauseAccount, type Db } from "@studio/db";
import type { Runtime } from "../runtime";
import type { VariantActivities, VariantResult, VariantProgress } from "./orchestration";

interface Reading {
  at: number;
  views: number;
}
interface Test {
  id: string;
  phase: 0 | 1 | 2;
  minutes: number;
  claimed_at: Date | null;
  due_at: Date | null;
  readings: Reading[];
  result: VariantResult | null;
  failure: string | null;
  account_id: AccountId;
  platform_post_id: string;
}

// Mean paired difference (B minus A) and sample standard deviation, in views/hour.
// Sequential exposure confounds age with treatment. A lead describes this sample only.
async function compare(db: Db, test: Test, final: Reading): Promise<VariantResult> {
  const [a0, a1, b0] = test.readings;
  const rate = (start: Reading, end: Reading) =>
    ((end.views - start.views) * HOUR) / (end.at - start.at);
  const a = rate(a0!, a1!);
  const b = rate(b0!, final);
  const prior = await db.query<{ result: VariantResult }>(
    `
    SELECT t.result FROM variant_tests t JOIN variant_tests current_test
      USING(brand_id,mode,series,kind,minutes)
    WHERE current_test.id=$1 AND t.result IS NOT NULL`,
    [test.id],
  );
  const differences = [...prior.rows.map(({ result }) => result.b - result.a), b - a];
  const n = differences.length;
  const meanDifference = differences.reduce((s, d) => s + d, 0) / n;
  const spread =
    n === 1
      ? null
      : Math.sqrt(differences.reduce((s, d) => s + (d - meanDifference) ** 2, 0) / (n - 1));
  return {
    a,
    b,
    n,
    meanDifference,
    spread,
    winner: n < 10 ? null : meanDifference === 0 ? "tie" : meanDifference > 0 ? "B" : "A",
  };
}

/** Persist operator-approved plans and claim each remote change once, outside DB transactions. */
export function createVariantActivities(
  rt: Pick<Runtime, "clock" | "db" | "publisher" | "config">,
): VariantActivities {
  const { db, clock, publisher } = rt;
  const mode = rt.config.publishMode;
  if (mode !== publisher.mode) throw new Error("Variant mode mismatch");
  async function stop(id: string, reason: string): Promise<VariantProgress> {
    await db.query(
      "UPDATE variant_tests SET finished_at=$2,failure=$3 WHERE id=$1 AND finished_at IS NULL",
      [id, clock.now(), reason],
    );
    return { status: "stopped", reason };
  }
  return {
    async register(plan) {
      if (
        plan.mode !== mode ||
        plan.platform !== "youtube" ||
        plan.operatorApproved !== true ||
        !["title", "cover"].includes(plan.kind) ||
        !plan.series.trim() ||
        !Number.isInteger(plan.minutes) ||
        plan.minutes < 1 ||
        plan.minutes > 2147483647 ||
        plan.variants.length !== 2 ||
        plan.variants[0].trim() === plan.variants[1].trim() ||
        plan.variants.some(
          (v) => !v.trim() || (plan.kind === "title" && (v.length > 100 || /[<>]/.test(v))),
        )
      )
        return null;
      const packageId = await reviewedVariants(db, plan.videoId, mode, plan.kind, plan.variants);
      if (!packageId) return null;
      const params = [
        plan.brandId,
        mode,
        plan.videoId,
        plan.series,
        plan.kind,
        JSON.stringify(plan.variants),
        plan.minutes,
      ];
      const { rows } = await db.query<{ id: string }>(
        `
        INSERT INTO variant_tests(brand_id,mode,publication_id,series,kind,variants,minutes,created_at)
        SELECT v.brand_id,p.mode,p.id,$4,$5,$6::jsonb,$7,$8 FROM publications p JOIN videos v ON v.id=p.video_id
        JOIN accounts a ON a.id=p.account_id AND a.mode=p.mode AND a.status='active'
        WHERE v.brand_id=$1 AND p.mode=$2 AND v.id=$3 AND p.platform='youtube'
          AND p.package_id=$9 AND v.cleared_package_id=p.package_id
          AND p.status='confirmed' AND p.platform_post_id IS NOT NULL AND p.published_at <= $8
        ON CONFLICT DO NOTHING RETURNING id`,
        [...params, clock.now(), packageId],
      );
      if (rows.length) return rows[0]!.id;
      // An exact replay resumes its original timer or returns the saved outcome.
      const existing = await db.query<{ id: string }>(
        `SELECT t.id FROM variant_tests t JOIN publications p ON p.id=t.publication_id
         WHERE t.brand_id=$1 AND t.mode=$2 AND p.video_id=$3 AND t.series=$4 AND p.package_id=$8
           AND t.kind=$5 AND t.variants=$6::jsonb AND t.minutes=$7`,
        [...params, packageId],
      );
      return existing.rows[0]?.id ?? null;
    },
    async advance(id) {
      const now = clock.now();
      const test = (
        await db.query<Test>(
          `
        SELECT t.*,p.account_id,p.platform_post_id FROM variant_tests t JOIN publications p ON p.id=t.publication_id
        WHERE t.id=$1 AND t.mode=$2 AND p.mode=t.mode AND p.platform='youtube'`,
          [id, mode],
        )
      ).rows[0];
      if (!test) return { status: "stopped", reason: "unknown test" };
      if (test.result) return { status: "finished", result: test.result };
      if (test.failure) return { status: "stopped", reason: test.failure };
      if (test.claimed_at) {
        // A lost response must never trigger another write or count as evidence.
        const expires = +test.claimed_at + 30 * MINUTE;
        if (+now >= expires) return stop(id, "unconfirmed change");
        return { status: "waiting", due: Math.min(expires, +now + MINUTE) };
      }
      if (test.due_at && now < test.due_at) return { status: "waiting", due: +test.due_at };
      const claim = await db.query(
        `UPDATE variant_tests SET claimed_at=$2
        WHERE id=$1 AND phase=$3 AND claimed_at IS NULL AND finished_at IS NULL`,
        [id, now, test.phase],
      );
      if (!claim.rowCount) return { status: "waiting", due: +now + 1000 };
      const account = await getAccount(db, test.account_id);
      if (account.status !== "active" || account.mode !== mode) return stop(id, "paused");
      const read = async () => {
        const { views } = await publisher.stats(account.id, test.platform_post_id);
        return views !== undefined && Number.isSafeInteger(views) && views >= 0
          ? { views, at: +clock.now() }
          : null;
      };
      try {
        // Allow timer jitter up to 1% (at most one minute), and use actual elapsed
        // time for rates. A later counter cannot reconstruct a missed boundary.
        const tolerance = Math.min(MINUTE, (test.minutes * MINUTE) / 100);
        if (test.due_at) {
          if (+now - +test.due_at >= tolerance) return stop(id, "missed window");
          const end = await read();
          if (end === null || end.views < test.readings.at(-1)!.views)
            return stop(id, "counter unavailable");
          if (end.at - +test.due_at >= tolerance) return stop(id, "missed window");
          if (test.phase === 2) {
            const result = await compare(db, test, end);
            await db.query(
              `UPDATE variant_tests SET result=$2::jsonb,finished_at=$3,readings=$4::jsonb,claimed_at=NULL WHERE id=$1 AND finished_at IS NULL`,
              [id, JSON.stringify(result), clock.now(), JSON.stringify([...test.readings, end])],
            );
            return { status: "finished", result };
          }
          test.readings.push(end);
        }
        if (test.phase === 2) return stop(id, "missing timer");
        await publisher.changeVariant(id, test.phase);
        const start = await read();
        if (start === null) return stop(id, "counter unavailable");
        const due = start.at + test.minutes * MINUTE;
        await db.query(
          `UPDATE variant_tests SET phase=phase+1,claimed_at=NULL,due_at=$2,readings=$3::jsonb WHERE id=$1 AND finished_at IS NULL`,
          [id, new Date(due), JSON.stringify([...test.readings, start])],
        );
        return { status: "waiting", due };
      } catch (error) {
        const kind =
          error instanceof Error && "kind" in error && typeof error.kind === "string"
            ? error.kind
            : "unknown";
        if (kind === "auth" && (await getAccount(db, account.id)).status === "active")
          await pauseAccount(db, account, "Variant authorization failed", clock.now());
        return stop(id, kind);
      }
    },
  };
}
