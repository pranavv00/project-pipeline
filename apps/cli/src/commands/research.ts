import { FormatBrief, type CandidateScores } from "@studio/core";
import { getBrandBySlug, getLatestArtifact, getVideo, listCandidates } from "@studio/db";
import {
  runResearch,
  watchPublic,
  watchVideo,
  type IdeaOutcome,
  type ResearchResult,
  type Runtime,
} from "@studio/workflows";
import type { Command } from "../command";

/** What `studio research` prints for one idea: the ruling, the source and the analyst's brief. */
export interface IdeaReport extends IdeaOutcome {
  sourceTitle?: string;
  velocityUnit?: "views/h" | "interactions/h";
  sourceUrl?: string;
  source?: string;
  scores?: CandidateScores | null;
  brief?: FormatBrief;
}

export interface ResearchReport {
  brandSlug: string;
  alreadyRan: boolean;
  result: ResearchResult;
  ideas: IdeaReport[];
}

/** Runs one brand's research for a day and gathers what the operator wants to read about it. */
export async function research(
  rt: Runtime,
  options: { brandSlug: string; day?: string },
): Promise<ResearchReport> {
  const result = await runResearch(rt, options);
  const service = rt.collectors;
  if (rt.config.sourcesMode === "live" && service?.enabled) {
    const brand = await getBrandBySlug(rt.db, options.brandSlug);
    if (brand && !brand.paused)
      await watchPublic(
        rt,
        brand,
        result.day,
        result.sources,
        service,
        (url) =>
          watchVideo(rt.agents, brand.id, url, {
            publicClip: true,
            model: rt.whisperModel,
            download: async (input, path) => {
              await service.run("video", brand, input, path);
            },
          }),
        result.alreadyRan,
      );
  }
  const ideas: IdeaReport[] = [];
  for (const idea of result.ideas) {
    const video = await getVideo(rt.db, idea.videoId);
    const candidate = video
      ? (await listCandidates(rt.db, video.brandId)).find((c) => c.candidateId === idea.candidateId)
      : undefined;
    const brief = await getLatestArtifact(rt.db, idea.videoId, "brief");
    ideas.push({
      ...idea,
      sourceTitle: candidate?.item.title,
      velocityUnit:
        candidate?.item.sourceItemId.startsWith("x:") ||
        (candidate?.item.source === "instagram" && candidate.item.stats.views === undefined)
          ? "interactions/h"
          : "views/h",
      sourceUrl: candidate?.item.url,
      source:
        candidate?.item.source === "rss" &&
        /^(x|google|google_news|google_trends|linkedin):/.test(candidate.item.sourceItemId)
          ? candidate.item.sourceItemId.split(":")[0]
          : candidate?.item.source,
      scores: candidate?.scores,
      brief: brief ? FormatBrief.parse(brief.content) : undefined,
    });
  }
  return { brandSlug: options.brandSlug, alreadyRan: result.alreadyRan, result, ideas };
}

const STATUS_LABEL: Record<IdeaOutcome["status"], string> = {
  approved: "APPROVED",
  awaiting_operator: "APPROVED BY THE EDITOR, WAITING FOR YOU",
  held_sensitive: "SENSITIVE, WAITING FOR YOU",
  rejected: "REJECTED",
};

const SOURCE_STATUS: Record<string, string> = {
  ok: "ok",
  failed: "FAILED",
  skipped_breaker_open: "skipped (it kept failing, retrying later)",
  not_configured: "not configured",
};

function scoreLine(scores: CandidateScores | null | undefined, unit = "views/h"): string {
  if (!scores) return "";
  const part = (label: string, value: number | null, digits: number, unit = "") =>
    value === null ? undefined : `${label} ${value.toFixed(digits)}${unit}`;
  return [
    `score ${scores.total}/100`,
    part("outlier", scores.outlier, 1, "x"),
    part("velocity", scores.velocity, 0, " " + unit),
    part("fit", scores.fit, 1, "/10"),
    part("novelty", scores.novelty, 2),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Plain text for the terminal. Kept apart from `research` so it can be tested on its own. */
export function formatResearch(report: ResearchReport): string {
  const { result, ideas } = report;
  const out: string[] = [];
  out.push(`Research for ${report.brandSlug}, ${result.day}`);
  if (report.alreadyRan) {
    out.push(
      "Today's research already ran. This is its result; nothing new was polled or decided.",
    );
  }
  out.push("");

  out.push("Sources");
  if (result.sources.length === 0) out.push("  none polled");
  for (const s of result.sources) {
    const state =
      s.source === "instagram" && s.tier === "collector" && s.status === "not_configured"
        ? "disabled (logged-out reels require login, HTTP 401)"
        : s.status === "ok"
          ? (s.origin ?? "ok")
          : (SOURCE_STATUS[s.status] ?? s.status);
    out.push(
      `  ${s.source.padEnd(16)} ${s.itemsRead} read (${s.newItems ?? 0} new, ${s.refreshedItems ?? 0} refreshed), ${s.duplicateItems ?? 0} duplicate, ${s.watched ?? 0} watched | ${s.tier ?? "official"} | ${state} | last success ${s.lastSuccessAt ?? "none"}${s.error ? " " + s.error : ""}`,
    );
  }
  for (const tier of ["official", "licensed", "collector"]) {
    const rows = result.sources.filter((s) => (s.tier ?? "official") === tier);
    if (rows.length)
      out.push(
        `  ${tier} total  ${rows.reduce((n, s) => n + s.itemsRead, 0)} read, ${rows.reduce((n, s) => n + (s.watched ?? 0), 0)} watched`,
      );
  }
  out.push(`  ${result.repeatsDropped} repeats and duplicates dropped`, "");

  if (result.stopped) {
    out.push(
      `Stopped early at the ${result.stopped.stage.replaceAll("_", " ")}: ${result.stopped.detail}`,
      "Nothing was approved after that point. The ideas are kept as candidates.",
      "",
    );
  }

  const kept = ideas.filter((idea) => idea.status !== "rejected");
  const rejected = ideas.filter((idea) => idea.status === "rejected");

  out.push(`Topics the editor-in-chief approved: ${kept.length}`, "");
  kept.forEach((idea, index) => {
    out.push(`${index + 1}. ${idea.topic}`);
    out.push(`   ${STATUS_LABEL[idea.status]}`);
    if (idea.angle) out.push(`   Angle: ${idea.angle}`);
    out.push(`   Why: ${idea.reason}`);
    if (idea.sourceTitle) out.push(`   Seen as: "${idea.sourceTitle}" (${idea.source})`);
    if (idea.sourceUrl) out.push(`   ${idea.sourceUrl}`);
    const scores = scoreLine(idea.scores, idea.velocityUnit);
    if (scores) out.push(`   Signals: ${scores}`);
    if (idea.brief) {
      const b = idea.brief;
      out.push(`   Brief (${b.styleSlug}, about ${Math.round(b.lengthSec)} s)`);
      out.push(`     Hook: ${b.hook}`);
      out.push(`     Beats: ${b.beats.map((beat) => beat.name).join(" > ")}`);
      out.push(`     Title pattern: ${b.titlePattern}`);
      out.push(`     Thumbnail: ${b.thumbnailPattern}`);
      out.push(`     Why it works: ${b.whyItWorks}`);
      out.push(`     Our gap: ${b.gap}`);
    }
    out.push("");
  });

  if (rejected.length > 0) {
    out.push(`Rejected: ${rejected.length}`);
    for (const idea of rejected) out.push(`  - ${idea.sourceTitle ?? idea.topic}: ${idea.reason}`);
    out.push("");
  }

  const waiting = kept.filter((idea) => idea.status !== "approved").length;
  if (waiting > 0) {
    out.push(
      `${waiting} ${waiting === 1 ? "topic is" : "topics are"} waiting for your approval before anything is made.`,
    );
  }
  return out.join("\n");
}

export const researchCommand: Command = {
  name: "research",
  usage: "research --brand <slug> [--day YYYY-MM-DD] [--json]",
  summary: "Scout, brief and rule on today's topics for one brand.",
  options: { brand: { type: "string" }, day: { type: "string" }, json: { type: "boolean" } },
  async run({ values, rt, out, fail }) {
    const brand = values.brand;
    const day = values.day;
    if (typeof brand !== "string")
      return fail("research needs --brand <slug>, for example --brand demo");
    if (typeof day === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return fail("--day must look like 2026-12-21");
    }
    const report = await research(rt, {
      brandSlug: brand,
      day: typeof day === "string" ? day : undefined,
    });
    out(values.json ? JSON.stringify(report, null, 2) : formatResearch(report));
    return 0;
  },
};
