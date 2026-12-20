import {
  EMBEDDING_DIMENSIONS,
  FitRating,
  HOUR,
  normalizeText,
  type CandidateId,
  type BrandId,
  type SourceItem,
} from "@studio/core";
import {
  authorHistory,
  type Queryable,
  nearestTopics,
  REPEAT_DISTANCE,
  saveScores,
  setCandidateVerdict,
} from "@studio/db";
import { watchOutliers } from "./watching";
import { pollSource, SOURCE_TIMEOUT_MS } from "./breaker";
import { novelty, outlier, totalScore, velocity } from "./scoring";
import type { RunScout, ScoredCandidate } from "./types";

function cosineDistance(a: number[], b: number[]) {
  let dot = 0;
  let aSquared = 0;
  let bSquared = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    aSquared += x * x;
    bSquared += y * y;
  }
  const distance = 1 - dot / Math.sqrt(aSquared * bSquared);
  if (!Number.isFinite(distance)) throw new Error("Undefined embedding distance");
  return distance;
}

// Keep the velocity numerator and author baseline in the same units. Views stay separate
// from X interactions and from Instagram likes and comments where view counts are absent.
async function engagement(
  tx: Queryable,
  brandId: BrandId,
  item: SourceItem,
  candidateId: CandidateId,
  at: Date,
) {
  const x = item.source === "rss" && item.sourceItemId.startsWith("x:");
  if (
    !x &&
    (item.source !== "instagram" ||
      item.stats.points === undefined ||
      item.stats.views !== undefined)
  ) {
    return {
      metric: (stats?: SourceItem["stats"]) => stats?.views,
      history: item.stats.views === undefined ? [] : await authorHistory(tx, brandId, item, at),
    };
  }
  const metric = (stats?: SourceItem["stats"]) => stats?.points;
  if (!item.authorId) return { metric, history: [] };
  const { rows: history } = await tx.query<{ views: number; ageHours: number }>(
    `SELECT (stats->>'points')::bigint AS views,
            extract(epoch FROM polled_at-published_at)/3600 AS "ageHours"
     FROM candidates WHERE brand_id=$1 AND source=$2 AND author_id=$3 AND id<>$4
       AND polled_at<=$5 AND published_at<polled_at AND stats ? 'points'
       AND (source='instagram' OR source_item_id LIKE 'x:%')`,
    [brandId, item.source, item.authorId, candidateId, at],
  );
  return { metric, history };
}

/** Refresh all observations, then rank only pending items that survive both repeat checks. */
export const runScout: RunScout = async (deps, brand) => {
  const { db, clock, sources, embedder, rateFit } = deps;
  const at = clock.now();
  const results = await Promise.all(
    sources.map((source) =>
      pollSource(deps, brand, source, source.timeoutMs ?? SOURCE_TIMEOUT_MS, at),
    ),
  );
  // Wait for all source writes so every score uses the same batch of author history.
  const observations = results.flatMap((result) => result.observations);
  const polls = [...new Map(observations.map((row) => [row.candidateId, row])).values()];
  const embeddings = polls.length ? await embedder.embed(polls.map((p) => p.item.title)) : [];
  // A zero vector has no cosine distance. Keep it out of pgvector and the
  // shortlist until a later poll can check it against the brand's history.
  const usable = embeddings.map((vector) => {
    // pgvector stores float32 values. Reject vectors that round to all zeros.
    return (
      vector.length === EMBEDDING_DIMENSIONS &&
      vector.every((value) => Number.isFinite(Math.fround(value))) &&
      vector.some((value) => Math.fround(value) !== 0)
    );
  });
  const candidates = polls
    .filter((_, index) => usable[index])
    .map(({ candidateId, item }) => ({ candidateId, item }));
  const ratings =
    rateFit && candidates.length ? FitRating.array().parse(await rateFit(brand, candidates)) : [];
  const fits = new Map(ratings.map((r) => [r.candidateId, r.fit]));
  const ranked: ScoredCandidate[] = [];
  let duplicatesFolded = 0;
  let repeatsDropped = 0;
  await db.transaction(async (tx) => {
    const pending = [];
    const held = [];
    for (const [index, { item, candidateId, prevStats, prevPolledAt }] of polls.entries()) {
      if (!usable[index]) {
        deps.log.warn("Holding candidate with invalid embedding", { candidateId });
        held.push({ item, candidateId });
        continue;
      }
      const embedding = embeddings[index]!;
      const [nearest] = await nearestTopics(tx, brand.id, embedding);
      if (nearest && !Number.isFinite(nearest.distance)) {
        throw new Error("Undefined topic history distance");
      }
      const { metric, history } = await engagement(tx, brand.id, item, candidateId, at);
      const ageHours = (at.getTime() - Date.parse(item.publishedAt ?? "")) / HOUR;
      const baseline = outlier(metric(item.stats), ageHours, history);
      const signals = {
        outlier: baseline.value,
        velocity: velocity(
          metric(item.stats),
          metric(prevStats ?? undefined),
          prevPolledAt ? (at.getTime() - prevPolledAt.getTime()) / HOUR : 0,
        ),
        fit: fits.get(candidateId) ?? null,
        novelty: novelty(nearest?.distance),
      };
      const scores = { ...signals, total: totalScore(signals) };
      const verdict = await saveScores(tx, candidateId, scores, embedding, baseline.method, at);
      if (verdict !== "pending") continue;
      if (nearest && nearest.distance <= REPEAT_DISTANCE) {
        await setCandidateVerdict(
          tx,
          candidateId,
          "rejected",
          "Repeat of " + nearest.topic,
          "scout",
          at,
        );
        repeatsDropped++;
      } else pending.push({ candidate: { item, candidateId, scores }, embedding });
    }

    // Stable sorting gives ties to the earlier source. Only survivors may displace another item.
    pending.sort((a, b) => b.candidate.scores.total - a.candidate.scores.total);
    const kept: typeof pending = [];
    for (const row of pending) {
      const match = kept.find(
        (other) => cosineDistance(row.embedding, other.embedding) <= REPEAT_DISTANCE,
      );
      if (!match) {
        kept.push(row);
        ranked.push(row.candidate);
        continue;
      }
      await setCandidateVerdict(
        tx,
        row.candidate.candidateId,
        "rejected",
        "Duplicate of " + match.candidate.candidateId,
        "scout",
        at,
      );
      duplicatesFolded++;
    }
    // Exact matches remain provable without vectors. Prefer a ranked item,
    // otherwise keep one pending representative for the next poll.
    const headline = (title: string) => normalizeText(title).trim().toLowerCase();
    const seen = new Map<string, CandidateId>(
      ranked.map((c) => [headline(c.item.title), c.candidateId]),
    );
    for (const { item, candidateId } of held) {
      // These rows skipped saveScores, so check freshness and verdict under the same row lock.
      const current = await tx.query(
        "SELECT id FROM candidates WHERE id = $1 AND polled_at = $2 AND verdict = 'pending' FOR UPDATE",
        [candidateId, at],
      );
      if (!current.rows.length) continue;
      const key = headline(item.title);
      const match = seen.get(key);
      if (match) {
        await setCandidateVerdict(
          tx,
          candidateId,
          "rejected",
          "Duplicate of " + match,
          "scout",
          at,
        );
        duplicatesFolded++;
      } else {
        seen.set(key, candidateId);
      }
    }
  });
  await watchOutliers(deps, brand, results, ranked);
  return {
    polledAt: at.toISOString(),
    sources: results.map((r) => r.report),
    ranked,
    repeatsDropped,
    duplicatesFolded,
  };
};
