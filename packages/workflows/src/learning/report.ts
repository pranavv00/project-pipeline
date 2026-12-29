import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_BRAIN_DIR } from "@studio/agents";
import { DAY, type Platform } from "@studio/core";
import {
  confirmedPosts,
  type ConfirmedPost,
  getBrandBySlug,
  learnedLessons,
  metricMedian,
  metricNames,
  observations,
  onCheckpoint,
  type Brand,
  type LearningScope,
  type Observation,
} from "@studio/db";
import { brandDay } from "../research/activities";
import type { Runtime } from "../runtime";
import { noteFolder, writeNote } from "./brain";

// ISO weeks belong to the year of their Thursday. Work on date labels to avoid DST offsets.
function monday(day: string) {
  const ms = Date.parse(day + "T00:00:00Z");
  return ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
}
function weekOf(day: string) {
  const start = monday(day);
  const year = new Date(start + 3 * DAY).getUTCFullYear();
  const number = 1 + (start - monday(year + "-01-04")) / (7 * DAY);
  return year + "-W" + String(number).padStart(2, "0");
}
function weekStart(week: string) {
  if (!/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(week)) throw new Error("Use --week YYYY-Www");
  const ms = monday(week.slice(0, 4) + "-01-04") + (Number(week.slice(-2)) - 1) * 7 * DAY;
  if (weekOf(new Date(ms).toISOString().slice(0, 10)) !== week) throw new Error("Invalid ISO week");
  return ms;
}

/** Compare actual local public hours, using only seven-day views from the requested cohort. */
export function slotAdvice(
  rows: Observation[],
  scope: LearningScope,
  platform: Platform,
  timezone: string,
) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    hourCycle: "h23",
  });
  const groups = new Map<string, Observation[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (
      r.brandId !== scope.brandId ||
      r.mode !== scope.mode ||
      r.platform !== platform ||
      r.checkpoint !== "7d" ||
      !onCheckpoint(r) ||
      r.stats.views === undefined ||
      seen.has(r.videoId)
    )
      continue;
    seen.add(r.videoId);
    const hour = formatter.format(r.published);
    const group = groups.get(hour) ?? [];
    group.push(r);
    groups.set(hour, group);
  }
  const bands = [...groups]
    .map(([hour, group]) => {
      const values = group.map((r) => r.stats.views!);
      return {
        hour,
        n: group.length,
        median: metricMedian(group, "views")!,
        min: Math.min(...values),
        max: Math.max(...values),
      };
    })
    .filter((band) => band.n >= 10)
    .sort((a, b) => b.median - a.median || a.hour.localeCompare(b.hour));
  const best = bands[0],
    second = bands[1];
  if (!best || !second || best.median === second.median)
    return `${platform} — No clear comparison with 10 videos per band (videos: ${seen.size}, bands: ${groups.size}). Keep configured slots.`;
  return `${platform} — Consider ${best.hour}:00–${best.hour}:59 ${timezone}. Median 7-day views ${best.median} (n=${best.n}, range ${best.min}–${best.max}) vs ${second.median} at ${second.hour}:00 (n=${second.n}, range ${second.min}–${second.max}).`;
}

function comparison(
  publications: ConfirmedPost[],
  rows: Observation[],
  brand: Brand,
  start: number,
) {
  const grew: string[] = [],
    dropped: string[] = [];
  const totals: string[] = [];
  const postCount = (n: number) => n + (n === 1 ? " post" : " posts");
  for (const platform of ["youtube", "instagram"] as const) {
    const counts = publications.filter((post) => post.platform === platform);
    const count = (week: number) =>
      counts.filter((post) => monday(brandDay(post.published, brand)) === week).length;
    const posts = rows.filter((r) => r.platform === platform);
    const current = posts.filter((r) => monday(brandDay(r.published, brand)) === start);
    const previous = posts.filter((r) => monday(brandDay(r.published, brand)) === start - 7 * DAY);
    const views = current.flatMap((r) => r.stats.views ?? []);
    totals.push(
      `${platform} — ${postCount(count(start))}, ${views.length ? views.reduce((sum, n) => sum + n, 0) + " views across " + postCount(views.length) : "views unavailable"} (previous week ${postCount(count(start - 7 * DAY))})`,
    );
    for (const metric of metricNames) {
      const a = metricMedian(previous, metric),
        b = metricMedian(current, metric);
      if (a === null || b === null || a === b) continue;
      (b > a ? grew : dropped).push(`${platform} ${metric} · ${a} → ${b}`);
    }
  }
  return { grew, dropped, totals };
}

/** Save and return the same Markdown, scoped to publication week in the brand timezone. */
export async function weeklyReport(
  rt: Runtime,
  slug: string,
  requested?: string,
  root = DEFAULT_BRAIN_DIR,
) {
  const brand = await getBrandBySlug(rt.db, slug);
  if (!brand) throw new Error(`Unknown brand "${slug}"`);
  const week = requested ?? weekOf(brandDay(rt.clock.now(), brand));
  const start = weekStart(week);
  const scope = { brandId: brand.id, mode: rt.config.publishMode };
  const dayOf = (date: Date) => monday(brandDay(date, brand));
  const now = rt.clock.now();
  const { grew, dropped, totals } = comparison(
    await confirmedPosts(rt.db, scope, now),
    (await observations(rt.db, scope, "24h")).filter((r) => r.captured <= now && onCheckpoint(r)),
    brand,
    start,
  );
  const mature = (await observations(rt.db, scope, "7d")).filter(
    (r) => r.captured <= now && dayOf(r.captured) <= start,
  );
  const changes = (await learnedLessons(rt.db, scope))
    .filter((r) => dayOf(r.created) === start)
    .slice(-3)
    .map((l) => l.statement);
  const editorial =
    changes.length === 0
      ? "Keep the current editorial brief."
      : scope.mode === "live"
        ? "The editor and writer will read these observations in their next brief."
        : "Simulated lessons stay in the dry-run notes. The live brief is unchanged.";
  const decisions: string[] = [];
  for (const platform of ["youtube", "instagram"] as const) {
    const advice = slotAdvice(mature, scope, platform, brand.profile.timezone);
    if (advice.includes("Consider")) decisions.push(advice);
    else changes.push(advice);
  }
  const experiments = await rt.db.query<{
    variable: string;
    platform: string;
    metric: string;
    finished: Date | null;
    result: { winner: string | null; videos: string[]; inconclusive?: string } | null;
  }>(
    `
    SELECT variable,platform,metric,finished_at AS finished,result FROM learning_experiments
    WHERE brand_id=$1 AND mode=$2 AND started_at <= $3 ORDER BY started_at DESC`,
    [brand.id, scope.mode, rt.clock.now()],
  );
  for (const e of experiments.rows) {
    if (e.finished && dayOf(e.finished) === start && e.result) {
      const outcome = e.result.inconclusive
        ? "Inconclusive (missing or late 7-day reading)."
        : `${e.result.winner === null ? "Tied" : e.result.winner + " led"} on median 7-day ${e.metric}.`;
      decisions.push(
        `Review ${e.platform} ${e.variable.replaceAll("_", " ")} test (${e.result.videos.length} videos). ${outcome}`,
      );
    }
    if (decisions.length >= 4) break;
  }
  if (week === weekOf(brandDay(rt.clock.now(), brand))) {
    const paused = await rt.db.query<{ platform: Platform }>(
      `
      SELECT platform FROM accounts WHERE brand_id=$1 AND mode=$2
      AND status IN ('paused','auth_error') ORDER BY platform`,
      [brand.id, scope.mode],
    );
    for (const account of paused.rows)
      decisions.push(`Review the paused ${account.platform} account before resuming collection.`);
  }
  const section = (label: string, items: string[], fallback: string) => [
    "",
    "## " + label,
    "",
    ...(items.length ? items : [fallback]).map((s) => "- " + s),
  ];
  const markdown = [
    `# ${brand.name} · ${week} · ${scope.mode === "live" ? "LIVE" : "DRY RUN"}`,
    "",
    "Confirmed posts by local publication week. Views and week-over-week median changes use available 24-hour readings.",
    "",
    ...totals.map((s) => "- " + s),
    ...section("What grew", grew, "No comparable increase."),
    ...section("What dropped", dropped, "No comparable decline."),
    ...section("What the system will change", [editorial, ...changes], "No change."),
    ...section("Operator decisions", decisions, "No slot or experiment decisions this week."),
  ].join("\n");
  const folder = join(noteFolder(root, slug, scope.mode), "reports");
  await mkdir(folder, { recursive: true });
  const saved = await writeNote(join(folder, week + ".md"), markdown + "\n");
  return saved.trimEnd();
}
