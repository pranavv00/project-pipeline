import "./results.css";
import Link from "next/link";
import type { PostResult } from "@studio/db";
import { resultSlots } from "../../actions";
import { brands } from "../../reads";
import { runtime } from "../../runtime";
import { ScreenHeader } from "../../ui/screen-header";
import { age, count, stamp } from "../../ui/format";
import { platformName } from "../../ui/icons";
import { Section } from "../../ui/parts";
import { SettingForm } from "../../ui/setting-form";
import { Snapshot } from "../../ui/shell-client";
import { readResults, type Results } from "./read";

const slotWords = {
  operator: "Moved by operator",
  results: "Slot chosen from results",
};

/** Explain the missing comparison without guessing at views. */
export function unavailable(p: PostResult) {
  if (p.ageHours < 24) return "First count after a day";
  if (p.views === null) return "No reading yet";
  if (p.sample === null) return "Counted too late to compare";
  if (p.sample < 10) return `${p.sample} of 10 posts needed`;
  return "Usual is zero";
}

function Comparison({ post: p, group: g }: { post: PostResult; group: Results }) {
  if (p.multiple === null) return <span className="result-reason">{unavailable(p)}</span>;
  const tip = `Views at ${p.checkpoint} divided by ${g.brand.name}’s median of ${count(p.median!)} across ${p.sample} ${platformName(p.platform)} posts.`;
  const distinct = g.best?.multiple !== g.worst?.multiple;
  const rank =
    distinct &&
    (p.multiple === g.best?.multiple ? "Best" : p.multiple === g.worst?.multiple ? "Worst" : null);
  const ratio = p.multiple.toFixed(2);
  const figure =
    p.multiple > 0 && ratio === "0.00"
      ? "<0.01"
      : ratio === "1.00" && p.multiple !== 1
        ? p.multiple > 1
          ? ">1.00"
          : "<1.00"
        : ratio;
  return (
    <div className="result-comparison">
      <strong
        tabIndex={0}
        data-tip={tip}
        data-up={p.multiple > 1 || undefined}
        aria-label={figure + " times. " + tip}
      >
        {figure}×
      </strong>
      <span>{rank ? rank + " so far" : "the usual"}</span>
    </div>
  );
}

function Totals({ groups, period }: { groups: Results[]; period: "daily" | "weekly" }) {
  const rows = groups
    .flatMap((g) => g[period].map((row) => ({ ...row, brand: g.brand })))
    .sort((a, b) => b.start.localeCompare(a.start));
  return (
    <div className="result-total">
      <h3>{period === "daily" ? "By day" : "By week"}</h3>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Scrollable totals">
        <table className="table">
          <thead>
            <tr>
              <th>{period === "daily" ? "Posted" : "Week of"}</th>
              <th>Platform</th>
              <th className="num">Counted</th>
              <th className="num">Views</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.start + r.platform + r.brand.id}>
                <th scope="row">
                  <time dateTime={r.start}>{shortDate(r.start)}</time>
                  {groups.length > 1 && <small>{r.brand.name}</small>}
                </th>
                <td>{platformName(r.platform)}</td>
                <td className="num">
                  {r.measured} of {r.posts}
                </td>
                <td className="num">{r.views === null ? "Pending" : count(r.views)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "13 Dec" for a calendar day that is already in the brand's own zone. */
const shortDate = (day: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(day + "T00:00:00Z"),
  );

type Row = { p: PostResult; g: Results };

function Thumb({ row: { p, g }, size }: { row: Row; size: "row" | "strip" }) {
  const cover = g.covers.get(p.publicationId);
  return (
    <Link
      className="thumb"
      href={`/today?${new URLSearchParams({ brand: g.brand.slug, open: p.videoId }).toString()}`}
      aria-label={"Open the details of " + p.title}
      prefetch={false}
    >
      {cover ? (
        <img src={`/media/${cover}?size=${size}`} loading="lazy" alt="" />
      ) : (
        <span>No cover</span>
      )}
    </Link>
  );
}

/** The post itself on its platform, or why there is nothing to open. */
function Watch({ row: { p, g }, dry }: { row: Row; dry: boolean }) {
  const url = g.urls.get(p.publicationId);
  if (dry) return <> · Dry run</>;
  if (!url?.startsWith("https://")) return null;
  return (
    <>
      {" · "}
      <a className="link" href={url} target="_blank" rel="noreferrer">
        Watch it
        <span className="sr-only"> on {platformName(p.platform)}</span>
      </a>
    </>
  );
}

/** The videos that did best against their own channel, one card per video. */
function Winners({ rows, now, dry }: { rows: Row[]; now: Date; dry: boolean }) {
  const seen = new Set<string>();
  const best = rows
    .filter(({ p }) => p.multiple !== null && p.multiple > 1)
    .sort((a, b) => b.p.multiple! - a.p.multiple!)
    .filter(({ p }) => !seen.has(p.videoId) && seen.add(p.videoId))
    .slice(0, 4);
  // Two cards or more make a comparison; the list below already shows a lone one.
  if (best.length < 2) return null;
  return (
    <section aria-labelledby="best">
      <h2 id="best" className="result-title">
        Your best
      </h2>
      <ol className="winners" role="list">
        {best.map((row) => (
          <li key={row.p.publicationId}>
            <Thumb row={row} size="strip" />
            <p className="winner-figure">
              <b className="figure">{row.p.multiple!.toFixed(1)}×</b> the usual
            </p>
            <h3 className="clamp-2">{row.p.title}</h3>
            <p className="result-info">
              {row.g.brand.name} · {platformName(row.p.platform)} ·{" "}
              <span className="nowrap">{age(row.p.publishedAt, now)}</span>
              <Watch row={row} dry={dry} />
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SlotSwitch({ group: { brand, enabled } }: { group: Results }) {
  return (
    <SettingForm
      action={resultSlots}
      className="result-setting"
      saved={{
        on: brand.name + ": results pick the posting times",
        off: brand.name + ": posting times stay as you set them",
      }}
      undo={{
        action: resultSlots,
        fields: { brand: brand.id, slots: enabled ? "on" : "off" },
      }}
    >
      <input type="hidden" name="brand" value={brand.id} />
      <button
        type="submit"
        role="switch"
        aria-checked={enabled}
        aria-label={"Choose slots from results for " + brand.name}
        name="slots"
        value={enabled ? "off" : "on"}
      >
        <span aria-hidden="true" />
        {brand.name}
      </button>
    </SettingForm>
  );
}

const PAGE = 12;

/**
 * Results: which videos beat what their channel usually gets. The best come first as covers, then
 * the newest posts a dozen at a time. Totals open on demand; the one setting sits last.
 */
export async function ResultsScreen({ slug, show = PAGE }: { slug?: string; show?: number }) {
  const { clock, mode, db } = await runtime();
  const now = clock.now();
  const dry = mode === "dry_run";
  const all = await brands();
  const selected = all.find((b) => b.slug === slug);
  const groups = await Promise.all(
    (selected ? [selected] : all).map((b) => readResults(db, b, mode, now)),
  );
  const rows: Row[] = groups
    .flatMap((g) => g.posts.map((p) => ({ g, p })))
    .sort(
      (a, b) =>
        // Posts with a verdict first: a wall of "not counted yet" answers nothing.
        Number(b.p.multiple !== null) - Number(a.p.multiple !== null) ||
        b.p.publishedAt.localeCompare(a.p.publishedAt),
    );
  const compared = rows.filter(({ p }) => p.multiple !== null);
  const above = compared.filter(({ p }) => p.multiple! > 1).length;
  const more = new URLSearchParams({
    ...(selected && { brand: selected.slug }),
    show: String(show + PAGE * 2),
  });
  return (
    <div className="screen results">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Results"
        path="/results"
        brands={all}
        selected={selected?.slug}
        title={
          compared.length
            ? `${count(above)} of ${count(compared.length)} posts beat the usual`
            : rows.length
              ? "Too early to compare"
              : "No confirmed posts"
        }
      >
        {!rows.length
          ? "A post appears here once its platform confirms it is public."
          : compared.length
            ? "The usual is the median for that brand and platform, at the same age."
            : "Comparing needs 10 posts from one brand on one platform, measured at the same age."}
        {dry && !!rows.length && " Simulated figures, not real viewers."}
      </ScreenHeader>
      {!!rows.length && (
        <>
          <Winners rows={compared} now={now} dry={dry} />
          <section aria-labelledby="posts">
            <h2 id="posts" className="result-title">
              Every post
            </h2>
            <ol className="result-list" role="list">
              {rows.slice(0, show).map((row) => {
                const { p, g } = row;
                const zone = g.brand.profile.timezone;
                return (
                  <li key={p.publicationId} className="result-grid">
                    <Thumb row={row} size="strip" />
                    <div className="result-post">
                      <h3>{p.title}</h3>
                      <p className="result-info">
                        {!selected && g.brand.name + " · "}
                        {platformName(p.platform)} ·{" "}
                        <time dateTime={p.publishedAt} title={stamp(p.publishedAt, zone)}>
                          {age(p.publishedAt, now)}
                        </time>
                        {p.slotRule !== "configured" && " · " + slotWords[p.slotRule]}
                        {p.slotSample !== null && ` · ${p.slotSample} posts`}
                        <Watch row={row} dry={dry} />
                      </p>
                    </div>
                    <div className="result-views">
                      {p.views !== null && (
                        <>
                          <span className="figure">{count(p.views)}</span>{" "}
                          <small
                            title={p.capturedAt ? "Read " + age(p.capturedAt, now) : undefined}
                          >
                            views
                            {p.viewsPerHour !== null && `, ${hourly(p.viewsPerHour)} an hour`}
                          </small>
                        </>
                      )}
                    </div>
                    <Comparison post={p} group={g} />
                  </li>
                );
              })}
            </ol>
            {rows.length > show && (
              <Link className="btn result-more" href={`/results?${more.toString()}`} scroll={false}>
                Show more
              </Link>
            )}
          </section>
          <details className="disclosure">
            <summary>Views by day and by week</summary>
            <div className="result-totals">
              <Totals groups={groups} period="daily" />
              <Totals groups={groups} period="weekly" />
            </div>
          </details>
        </>
      )}
      {!!groups.length && (
        <Section id="slots" title="Let results pick the posting times">
          <p className="note">
            When on, new videos go to whichever of your posting times has done best. Posts already
            booked stay put.
          </p>
          <div className="result-settings">
            {groups.map((g) => (
              <SlotSwitch key={g.brand.id} group={g} />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

/** Views an hour, short enough to read at a glance. */
const hourly = (n: number) => (n > 0 && n < 1 ? "under 1" : count(Math.round(n)));
