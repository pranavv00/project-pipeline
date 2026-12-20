import { listCandidates, type Brand } from "@studio/db";
import { type Ledger, Limited } from "../scout/quota";
import { WorkerFailure } from "../scout/collectors/process";
import { publicVideo, type Collectors } from "../scout/collectors";
import { FormatCard } from "./index";

interface WatchRow {
  source: string;
  tier?: string;
  watched?: number;
}
interface Poll {
  id: number;
  source: string;
  tier: string;
  watched: number;
  started_at: Date;
  fetched: number;
}

/** Watch this live poll's best public shorts. Replays read the existing counters only. */
export async function watchPublic(
  { db }: Ledger,
  brand: Brand,
  day: string,
  reports: WatchRow[],
  service: Collectors,
  analyze: (url: string) => Promise<FormatCard>,
  replay: boolean,
) {
  const { rows } = await db.query<Poll>(
    `SELECT DISTINCT ON (source,tier) id,source,tier,started_at,watched,fetched
 FROM scout_polls WHERE brand_id=$1 AND day=$2 AND origin='live'
 ORDER BY source,tier,started_at DESC,id DESC`,
    [brand.id, day],
  );
  const budget = brand.profile.dailyWatchBudget ?? 20;
  if (!replay && !service.reason("video", brand) && budget) {
    const candidates = (await listCandidates(db, brand.id))
      .filter((c) => c.scores && c.verdict !== "rejected")
      .sort((a, b) => (b.scores?.outlier ?? 0) - (a.scores?.outlier ?? 0));
    const seen = new Set<string>();
    for (const { item, polledAt, candidateId } of candidates) {
      const url = publicVideo(item.url);
      if (!url || seen.has(url) || (item.durationSec ?? 0) > 180 || !polledAt) continue;
      if (
        item.source === "instagram" &&
        brand.profile.sources.watchMediaIds?.includes(item.sourceItemId)
      )
        continue;
      const source = item.source === "rss" ? item.sourceItemId.split(":")[0] : item.source;
      const matches = rows.filter(
        (r) => r.source === source && +r.started_at === +polledAt && r.fetched > r.watched,
      );
      const poll =
        matches.find((r) => service.observed(brand, item) && r.tier === "collector") ??
        matches.find((r) => r.tier === "official") ??
        matches[0];
      if (!poll) continue;
      seen.add(url);
      const reserved = await db.transaction(async (tx) => {
        await tx.query("SELECT id FROM brands WHERE id=$1 FOR UPDATE", [brand.id]);
        const {
          rows: [usage],
        } = await tx.query<{ n: number; seen: boolean }>(
          `SELECT sum(cardinality(watch_attempts)) AS n,bool_or($3=ANY(watch_attempts)) AS seen
 FROM scout_polls WHERE brand_id=$1 AND day=$2`,
          [brand.id, day, candidateId],
        );
        if (!usage || usage.n >= budget || usage.seen) return false;
        await tx.query(
          "UPDATE scout_polls SET watch_attempts=array_append(watch_attempts,$2::text) WHERE id=$1",
          [poll.id, candidateId],
        );
        return true;
      });
      if (!reserved) continue;
      let card: FormatCard;
      try {
        card = FormatCard.parse(await analyze(url));
      } catch (error) {
        if (error instanceof Limited) break;
        if (!(error instanceof WorkerFailure))
          await service.record("video", brand, "analysis failed");
        continue;
      }
      await db.query(
        "UPDATE scout_polls SET watched=watched+1,format_cards=format_cards||$2::jsonb WHERE id=$1",
        [poll.id, JSON.stringify({ [candidateId]: card })],
      );
      poll.watched++;
      await service.record("video", brand, "1 watched");
    }
  }
  for (const report of reports) {
    const poll = rows.find((r) => r.source === report.source && r.tier === report.tier);
    if (poll) report.watched = poll.watched;
  }
}
