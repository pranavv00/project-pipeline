import { createHash } from "node:crypto";
import {
  detectSensitive,
  EditorDecision,
  type CandidateId,
  type CandidateScores,
  type FormatBrief,
  type RejectReason,
  type SourceItem,
} from "@studio/core";
import type { Brand } from "@studio/db";
import { z } from "zod";
import type { BrainNote } from "../brain/brain";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { describeBrand, describeItem, matchBannedTopic, overlap, roleNotes } from "./shared";

export interface ShortlistEntry {
  candidateId: CandidateId;
  item: SourceItem;
  scores: CandidateScores;
  brief: FormatBrief;
}

export interface EditorInput {
  brand: Brand;
  shortlist: readonly ShortlistEntry[];
  /** Topics the brand published or queued recently, in our words. */
  recentTopics: readonly string[];
  /** The brand's active lessons. */
  lessons: readonly string[];
  /** Topics already approved for this brand today, which count against the daily maximum. */
  approvedToday?: number;
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

// The agent answers per source item id, because candidate ids are made by the
// database at run time and a recording could never know them.
const [ApproveShape, RejectShape] = EditorDecision.options;
export const AgentDecision = z.discriminatedUnion("verdict", [
  ApproveShape.omit({ candidateId: true }).extend({ sourceItemId: z.string().min(1) }),
  RejectShape.omit({ candidateId: true }).extend({ sourceItemId: z.string().min(1) }),
]);
export type AgentDecision = z.infer<typeof AgentDecision>;
export const EditorAnswer = z.object({ decisions: z.array(AgentDecision) });
export type EditorAnswer = z.infer<typeof EditorAnswer>;

/** The recording key for a slate: the brand and a hash of the slate's source item ids. */
export function editorFixtureKey(
  brandSlug: string,
  shortlist: readonly { item: SourceItem }[],
): string {
  const ids = shortlist
    .map((e) => e.item.sourceItemId)
    .sort()
    .join("\n");
  return `${brandSlug}-${createHash("sha256").update(ids).digest("hex").slice(0, 12)}`;
}

const TASK = `Your task: you are the editor-in-chief. Rule on every candidate on today's shortlist: approve it as a topic for one of our videos, or reject it with a reason.

Reject repeats of recent topics (unless something material changed), banned and off-brand topics, weak signals, stale stories, and stories where we have nothing to add. For each approval give the topic and the angle in our own words, why, how many hours the topic stays fresh, whether it is breaking news, and whether it is sensitive (deaths, communal issues, elections, health or money advice, allegations about real people).

Be decisive and brief. A reason is one or two sentences an operator can act on. Answer with one decision per candidate, using its sourceItemId.`;

function describeEntry(entry: ShortlistEntry): string {
  const s = entry.scores;
  const fmt = (n: number | null, digits = 1) => (n === null ? "n/a" : n.toFixed(digits));
  return [
    dataBlock(
      "candidate",
      JSON.stringify({
        sourceItemId: entry.item.sourceItemId,
        style: entry.brief.styleSlug,
        whyItWorks: entry.brief.whyItWorks,
        gap: entry.brief.gap,
      }),
    ),
    `scores: total ${s.total.toFixed(0)}/100, outlier ${fmt(s.outlier)}x, velocity ${fmt(s.velocity, 0)} views/h, fit ${fmt(s.fit)}/10, novelty ${fmt(s.novelty, 2)}`,
    describeItem(entry.item),
  ].join("\n");
}

function checkAnswer(
  answer: EditorAnswer,
  shortlist: readonly ShortlistEntry[],
): string | undefined {
  const wanted = shortlist.map((e) => e.item.sourceItemId);
  const given = answer.decisions.map((d) => d.sourceItemId);
  const missing = wanted.filter((id) => !given.includes(id));
  const unknown = given.filter((id) => !wanted.includes(id));
  const doubled = given.filter((id, i) => given.indexOf(id) !== i);
  const problems = [
    missing.length ? `no decision for: ${missing.join(", ")}` : "",
    unknown.length ? `decisions for ids not on the shortlist: ${unknown.join(", ")}` : "",
    doubled.length ? `more than one decision for: ${[...new Set(doubled)].join(", ")}` : "",
  ].filter(Boolean);
  return problems.length
    ? `Give exactly one decision per shortlisted candidate:\n${dataBlock("decision errors", problems.join("; "))}`
    : undefined;
}

/**
 * The editor-in-chief. The agent rules on each candidate; then code enforces
 * what must not depend on an agent: banned topics are rejected, sensitive
 * topics are flagged, and approvals stop at the brand's daily maximum.
 */
export async function decideTopics(
  runner: AgentRunner,
  input: EditorInput,
): Promise<EditorDecision[]> {
  const { brand, shortlist } = input;
  if (shortlist.length === 0) return [];
  const approvedToday = input.approvedToday ?? 0;
  const max = brand.profile.dailyTopics.max;

  const context = [
    `Daily topics: approve at least ${brand.profile.dailyTopics.min} and at most ${max}. ${approvedToday} already approved today.`,
    dataBlock("recent topics", JSON.stringify(input.recentTopics)),
    dataBlock("lessons", JSON.stringify(input.lessons)),
  ].join("\n\n");

  const { output } = await runner.run({
    role: "editor_in_chief",
    schema: EditorAnswer,
    system: systemPrompt(describeBrand(brand), roleNotes(input.notes ?? []), TASK),
    prompt: `${context}\n\nToday's shortlist:\n\n${shortlist.map(describeEntry).join("\n\n")}`,
    tools: "none",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: editorFixtureKey(brand.slug, shortlist),
    offline: () => offlineDecisions(input),
    check: (answer) => checkAnswer(answer, shortlist),
  });

  const bySourceId = new Map(output.decisions.map((d) => [d.sourceItemId, d]));
  const decisions = shortlist.map((entry): EditorDecision => {
    const { sourceItemId: _, ...rest } = bySourceId.get(entry.item.sourceItemId)!;
    return { ...rest, candidateId: entry.candidateId };
  });
  return enforceEditorRules(brand, shortlist, decisions, approvedToday);
}

/**
 * The rules no agent answer can change. Runs on the agent's decisions in
 * shortlist order and returns them in the same order.
 */
export function enforceEditorRules(
  brand: Brand,
  shortlist: readonly ShortlistEntry[],
  decisions: readonly EditorDecision[],
  approvedToday = 0,
): EditorDecision[] {
  const entries = new Map(shortlist.map((e) => [e.candidateId, e]));

  const guarded = decisions
    .filter((d) => entries.has(d.candidateId))
    .map((d): EditorDecision => {
      const entry = entries.get(d.candidateId)!;
      const texts = [
        entry.item.title,
        entry.item.summary,
        ...(d.verdict === "approve" ? [d.topic, d.angle] : []),
      ];
      const banned = matchBannedTopic(texts, brand.profile.bannedTopics);
      if (banned) {
        return {
          verdict: "reject",
          candidateId: d.candidateId,
          rejectReason: "banned_topic",
          reason: `Matches the brand's banned topic "${banned}". Rejected by rule, whatever the editor said.`,
        };
      }
      if (d.verdict === "approve") {
        const categories = detectSensitive(...texts);
        if (categories.length && !d.sensitive) {
          return {
            ...d,
            sensitive: true,
            reason: `${d.reason} Flagged sensitive by the keyword check (${categories.join(", ")}), so it goes to the operator.`,
          };
        }
      }
      return d;
    });

  // Keep the strongest approvals up to today's remaining room.
  const room = Math.max(0, brand.profile.dailyTopics.max - approvedToday);
  const keep = new Set(
    guarded
      .filter((d) => d.verdict === "approve")
      .sort(
        (a, b) =>
          (entries.get(b.candidateId)?.scores.total ?? 0) -
          (entries.get(a.candidateId)?.scores.total ?? 0),
      )
      .slice(0, room)
      .map((d) => d.candidateId),
  );
  return guarded.map((d) =>
    d.verdict === "approve" && !keep.has(d.candidateId)
      ? {
          verdict: "reject",
          candidateId: d.candidateId,
          rejectReason: "weak_signal",
          reason: `Over today's limit of ${brand.profile.dailyTopics.max} topics; it ranked below the ones approved. Was: ${d.topic}.`,
        }
      : d,
  );
}

/** A deterministic editor for any slate. The code guards still run after it. */
export function offlineDecisions(input: EditorInput): EditorAnswer {
  const { brand } = input;
  const decisions = input.shortlist.map(({ item, scores, brief }): AgentDecision => {
    const sourceItemId = item.sourceItemId;
    const reject = (rejectReason: RejectReason, reason: string): AgentDecision => ({
      verdict: "reject",
      sourceItemId,
      rejectReason,
      reason,
    });
    const banned = matchBannedTopic([item.title, item.summary], brand.profile.bannedTopics);
    if (banned) return reject("banned_topic", `Falls under the banned topic "${banned}".`);
    const repeat = input.recentTopics.find((t) => overlap(item.title, t) >= 0.6);
    if (repeat) return reject("repeat", `Covers the same ground as a recent topic: "${repeat}".`);
    if (scores.fit !== null && scores.fit < 4) {
      return reject(
        "off_brand",
        `Fit is ${scores.fit.toFixed(1)}/10; outside what this audience comes to us for.`,
      );
    }
    if (scores.total < 35) {
      return reject(
        "weak_signal",
        `Ranked ${scores.total.toFixed(0)}/100; not enough pull to earn a slot today.`,
      );
    }
    const explainer = brief.styleSlug.includes("explainer");
    const signals = [
      scores.outlier !== null ? `${scores.outlier.toFixed(1)}x its channel's usual views` : "",
      scores.fit !== null ? `fit ${scores.fit.toFixed(1)}/10` : "",
    ].filter(Boolean);
    return {
      verdict: "approve",
      sourceItemId,
      // Seven words at most, under the copied-wording threshold.
      topic: item.title.split(/\s+/).slice(0, 7).join(" "),
      angle: brief.gap,
      reason: `Ranked ${scores.total.toFixed(0)}/100${signals.length ? ` (${signals.join(", ")})` : ""}. Fits the ${brief.styleSlug} style.`,
      freshnessHours: explainer ? 72 : 24,
      breaking: (scores.outlier ?? 0) >= 5,
      sensitive: detectSensitive(item.title, item.summary).length > 0,
    };
  });
  return { decisions };
}
