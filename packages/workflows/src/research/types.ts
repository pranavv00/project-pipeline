import type { ResearchSource, Tier } from "@studio/agents";
import type {
  BrandId,
  CandidateId,
  CandidateScores,
  EditorDecision,
  SourceKind,
  VideoId,
} from "@studio/core";

/**
 * The research workflow's contract: what the orchestration asks for and what
 * comes back. Everything here is plain JSON, because in production these
 * values cross the Temporal activity boundary.
 */

export interface ResearchInput {
  brandId: BrandId;
  /** The calendar day in the brand's timezone, YYYY-MM-DD. One research run per brand per day. */
  day: string;
}

export interface SourceSummary {
  source: ResearchSource["kind"];
  origin?: "live" | "recorded";
  tier?: Tier;
  lastSuccessAt?: string | null;
  watched?: number;
  duplicateItems?: number;
  status: "ok" | "failed" | "skipped_breaker_open" | "not_configured";
  itemsRead: number;
  /** Items this brand had not seen before, and items already known whose numbers were refreshed. */
  newItems?: number;
  refreshedItems?: number;
  error?: string;
}

/** A scouted item that made the shortlist. It already has a video row in `candidate`. */
export interface Idea {
  videoId: VideoId;
  candidateId: CandidateId;
  title: string;
  url: string;
  source: SourceKind;
  scores: CandidateScores;
}

export interface ScoutResult {
  sources: SourceSummary[];
  shortlist: Idea[];
  repeatsDropped: number;
}

/**
 * Why an agent step gave no result, when retrying will not help.
 * A failure that might pass on retry is thrown instead, and the runtime retries it.
 */
export type AgentStop = "over_budget" | "invalid_output";

export type BriefResult = { ok: true } | { ok: false; stop: AgentStop; detail: string };

export type DecideResult =
  { ok: true; decisions: EditorDecision[] } | { ok: false; stop: AgentStop; detail: string };

export type IdeaStatus =
  /** Cleared for production. */
  | "approved"
  /** The brand is on approve_all, so the operator decides. */
  | "awaiting_operator"
  /** A sensitive topic. The operator decides, whatever the autonomy mode. */
  | "held_sensitive"
  | "rejected";

export interface IdeaOutcome {
  videoId: VideoId;
  candidateId: CandidateId;
  status: IdeaStatus;
  topic: string;
  angle?: string;
  reason: string;
}

export interface ResearchActivities {
  /** Polls every source, scores and ranks, and opens a video row for each shortlisted item. */
  scout(input: ResearchInput): Promise<ScoutResult>;
  /** The analyst writes the format brief and stores it as the video's first artifact. */
  writeBrief(input: { brandId: BrandId; videoId: VideoId }): Promise<BriefResult>;
  /** The editor-in-chief rules on the briefed ideas. Writes nothing. */
  decideTopics(input: ResearchInput & { videoIds: VideoId[] }): Promise<DecideResult>;
  /**
   * Applies one ruling: lock the topic, then approve, hold for the operator, or reject.
   * Run in rank order, one at a time, because the daily cap and the
   * same-day repeat check depend on what was admitted before.
   */
  admitIdea(input: { brandId: BrandId; decision: EditorDecision }): Promise<IdeaOutcome>;
  /** Ends an idea that cannot go on, with the reason kept for the operator. */
  dropIdea(input: { videoId: VideoId; reason: string }): Promise<void>;
  /** Tells the operator the day's research stopped early. */
  alertResearchStopped(input: ResearchInput & { stage: string; detail: string }): Promise<void>;
}

export interface ResearchResult {
  day: string;
  sources: SourceSummary[];
  repeatsDropped: number;
  ideas: IdeaOutcome[];
  /** Set when the run ended before every idea was ruled on. */
  stopped?: { stage: "analyst" | "editor_in_chief"; stop: AgentStop; detail: string };
}
