import { FitRating, HOUR, type SourceItem } from "@studio/core";
import {
  authorHistory,
  nearestTopics,
  recordItemsRead,
  REPEAT_DISTANCE,
  saveScores,
  setCandidateVerdict,
  upsertCandidate,
} from "@studio/db";
import { pollSource } from "./breaker";
import { novelty, outlier, totalScore, velocity } from "./scoring";
import type { RunScout, ScoredCandidate } from "./types";

export const runScout: RunScout = async (deps, brand) => {
  const { db, clock, sources, embedder, rateFit } = deps;
  const at = clock.now();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: brand.profile.timezone }).format(at);
  const results = await Promise.all(sources.map((source) => pollSource(deps, brand, source)));
  const unique = new Map<string, SourceItem>();
  for (const { items, report } of results) {
    if (items.length)
      await recordItemsRead(
        db,
        brand.id,
        day,
        report.source,
        items.map((i) => i.sourceItemId),
      );
    for (const item of items) unique.set(JSON.stringify([item.source, item.sourceItemId]), item);
  }
  // Store the whole batch before choosing baselines so source order cannot affect scores.
  const polls = await db.transaction(async (tx) => {
    const rows = [];
    for (const item of unique.values()) {
      const row = await upsertCandidate(tx, brand.id, item, at);
      if (row) rows.push({ ...row, item });
    }
    return rows;
  });
  const embeddings = polls.length ? await embedder.embed(polls.map((p) => p.item.title)) : [];
  const candidates = polls.map(({ candidateId, item }) => ({ candidateId, item }));
  const ratings =
    rateFit && candidates.length ? FitRating.array().parse(await rateFit(brand, candidates)) : [];
  const fits = new Map(ratings.map((r) => [r.candidateId, r.fit]));
  const ranked: ScoredCandidate[] = [];
  let repeatsDropped = 0;
  await db.transaction(async (tx) => {
    for (const [index, { item, candidateId, prevStats, prevPolledAt }] of polls.entries()) {
      const embedding = embeddings[index]!;
      const [nearest] = await nearestTopics(tx, brand.id, embedding);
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
      await saveScores(tx, candidateId, scores, embedding, baseline.method, at);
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
      } else ranked.push({ item, candidateId, scores });
    }
  });
  ranked.sort((a, b) => b.scores.total - a.scores.total);
  return {
    polledAt: at.toISOString(),
    sources: results.map((r) => r.report),
    ranked,
    repeatsDropped,
  };
};
