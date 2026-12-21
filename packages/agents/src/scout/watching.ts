import type { Brand } from "@studio/db";
import { FormatCard } from "../watch";
import type { pollSource } from "./breaker";
import type { ScoredCandidate, ScoutDeps } from "./types";

/** Reserve before network I/O. Retries cannot download the same clip twice or exceed the day cap. */
export async function watchOutliers(
  deps: ScoutDeps,
  brand: Brand,
  results: Awaited<ReturnType<typeof pollSource>>[],
  ranked: ScoredCandidate[],
) {
  const budget = brand.profile.dailyWatchBudget ?? 20;
  if (!deps.watch || !budget) return;
  const eligible = ranked
    .filter(
      ({ item }) =>
        item.source === "instagram" &&
        brand.profile.sources.watchMediaIds?.includes(item.sourceItemId) &&
        (item.durationSec ?? 0) <= 180,
    )
    .sort((a, b) => (b.scores.outlier ?? 0) - (a.scores.outlier ?? 0));
  const poll = results.find((p) => p.report.source === "instagram" && p.report.tier === "official");
  if (!poll) return;
  for (const { candidateId, item } of eligible) {
    const url = poll.media.get(item.sourceItemId);
    if (!url) continue;
    const reserved = await deps.db.transaction(async (tx) => {
      await tx.query("SELECT id FROM brands WHERE id=$1 FOR UPDATE", [brand.id]);
      const { rows } = await tx.query<{ n: number; seen: boolean }>(
        `SELECT sum(cardinality(watch_attempts)) AS n,bool_or($3=ANY(watch_attempts)) AS seen
 FROM scout_polls WHERE brand_id=$1 AND day=$2`,
        [brand.id, poll.day, candidateId],
      );
      if (rows[0]!.n >= budget) return "full";
      if (rows[0]!.seen) return "seen";
      await tx.query(
        "UPDATE scout_polls SET watch_attempts=array_append(watch_attempts,$2::text) WHERE id=$1",
        [poll.pollId, candidateId],
      );
      return "reserved";
    });
    if (reserved === "full") break;
    if (reserved === "seen") continue;
    let card: FormatCard;
    try {
      card = FormatCard.parse(await deps.watch(url));
    } catch {
      deps.log.warn("Video analysis unavailable", { candidateId });
      continue;
    }
    await deps.db.query(
      "UPDATE scout_polls SET watched=watched+1, format_cards=format_cards || $2::jsonb WHERE id=$1",
      [poll.pollId, JSON.stringify({ [candidateId]: card })],
    );
    poll.report.watched++;
  }
}
