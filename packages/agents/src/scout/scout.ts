import {
  EMBEDDING_DIMENSIONS,
  FitRating,
  HOUR,
  normalizeText,
  type CandidateId,
} from "@studio/core";
import {
  authorHistory,
  nearestTopics,
  REPEAT_DISTANCE,
  saveScores,
  setCandidateVerdict,
} from "@studio/db";
import { pollSource, SOURCE_TIMEOUT_MS } from "./breaker";
import { novelty, outlier, totalScore, velocity } from "./scoring";
import type { RunScout, ScoredCandidate } from "./types";

function cosineDistance(a: number[], b: number[]) {
  let dot = 0;
  let aSquared = 0;
  let bSquared = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i]!;
    dot += x * y;
    aSquared += x * x;
    bSquared += y * y;
  }
  const distance = 1 - dot / Math.sqrt(aSquared * bSquared);
  if (!Number.isFinite(distance)) throw new Error("Undefined embedding distance");
  return distance;
}

/** Refresh all observations, then rank only pending items that survive both repeat checks. */
export const runScout: RunScout = async (deps, brand) => {
  const { db, clock, sources, embedder, rateFit } = deps;
  const at = clock.now();
  const results = await Promise.all(
    sources.map((source) => pollSource(deps, brand, source, SOURCE_TIMEOUT_MS, at)),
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
      const history =
        item.stats.views === undefined ? [] : await authorHistory(tx, brand.id, item, at);
      const ageHours = (at.getTime() - Date.parse(item.publishedAt ?? "")) / HOUR;
      const baseline = outlier(item.stats.views, ageHours, history);
      const signals = {
        outlier: baseline.value,
        velocity: velocity(
          item.stats.views,
          prevStats?.views,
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
  return {
    polledAt: at.toISOString(),
    sources: results.map((r) => r.report),
    ranked,
    repeatsDropped,
    duplicatesFolded,
  };
};
