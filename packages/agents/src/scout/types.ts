import type {
  CandidateId,
  CandidateScores,
  Clock,
  Embedder,
  FitRating,
  Logger,
  SourceItem,
  SourceKind,
} from "@studio/core";
import type { Brand, Db } from "@studio/db";

/** The contract for the scout stage: poll every source, score, rank. */

export interface HttpResponse {
  status: number;
  body: string;
}

/**
 * All web access in the scout goes through this, so a run can be replayed
 * from recorded responses and a test can make one source fail or hang.
 */
export interface HttpClient {
  get(url: string, options?: { headers?: Record<string, string> }): Promise<HttpResponse>;
}

/**
 * Reads a tracked account's recent posts through Instagram Business Discovery.
 * The call needs the brand's own Instagram token, which only the publisher
 * holds, so the scout is handed this function and never the token.
 */
export type InstagramDiscovery = (username: string) => Promise<SourceItem[]>;

export interface ResearchSource {
  readonly kind: SourceKind;
  /** False when the brand lists nothing for this source or a key it needs is missing. */
  isConfigured(brand: Brand): boolean;
  poll(brand: Brand): Promise<SourceItem[]>;
}

export interface SourceReport {
  source: SourceKind;
  status: "ok" | "failed" | "skipped_breaker_open" | "not_configured";
  itemsRead: number;
  error?: string;
}

export interface ScoredCandidate {
  candidateId: CandidateId;
  item: SourceItem;
  scores: CandidateScores;
}

/** Asks the scout agent how well each candidate fits the brand. */
export type RateFit = (
  brand: Brand,
  candidates: readonly { candidateId: CandidateId; item: SourceItem }[],
) => Promise<FitRating[]>;

export interface ScoutDeps {
  db: Db;
  sources: readonly ResearchSource[];
  embedder: Embedder;
  clock: Clock;
  log: Logger;
  /** Without it, fit is left null and the rank uses the other signals. */
  rateFit?: RateFit;
}

export interface ScoutReport {
  polledAt: string;
  /** One entry per source, including the ones that failed or were skipped. */
  sources: SourceReport[];
  /** New and updated candidates, best first, with near-repeats of the brand's past topics removed. */
  ranked: ScoredCandidate[];
  /** Candidates dropped because the brand already covered or queued the topic. */
  repeatsDropped: number;
}

/** Implemented in `./scout.ts`. Safe to run twice: the second run updates, never duplicates. */
export type RunScout = (deps: ScoutDeps, brand: Brand) => Promise<ScoutReport>;
