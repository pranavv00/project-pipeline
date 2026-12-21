import "./results.css";
import type { PostResult } from "@studio/db";
import { resultSlots } from "../../actions";
import { brands } from "../../reads";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { age, count, stamp } from "../../ui/format";
import { Platform, platformName } from "../../ui/icons";
import { EmptyState, PageHeader, Section } from "../../ui/parts";
import { Snapshot, UpdatedAgo } from "../../ui/shell-client";
import { readResults, type Results } from "./read";

const slotWords = {
  configured: "Configured slot",
  operator: "Moved by operator",
  results: "Slot chosen from results",
};

/** Explain the missing comparison without guessing at views. */
export function unavailable(p: PostResult) {
  if (p.ageHours < 24) return "Under 24 hours";
  if (p.views === null) return "No reading yet";
  if (p.sample === null) return "Outside checkpoint";
  if (p.sample < 10) return `${p.sample} of 10 comparable posts`;
  return "Zero median";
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
      {rank && <span>{rank}</span>}
      <strong tabIndex={0} data-tip={tip} aria-label={figure + " times. " + tip}>
        {figure}×
      </strong>
    </div>
  );
}

function Totals({
  groups,
  period,
  dry,
}: {
  groups: Results[];
  period: "daily" | "weekly";
  dry: boolean;
}) {
  const rows = groups
    .flatMap((g) => g[period].map((row) => ({ ...row, brand: g.brand })))
    .sort((a, b) => b.start.localeCompare(a.start));
  return (
    <Section id={period} title={period === "daily" ? "By day" : "By week"}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{period === "daily" ? "Published" : "Week of"}</th>
              <th>Platform</th>
              <th className="num">Measured</th>
              <th className="num">Views</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.start + r.platform + r.brand.id}>
                <th scope="row">
                  {r.start}
                  {groups.length > 1 && <small>{r.brand.name}</small>}
                </th>
                <td>
                  {platformName(r.platform)}
                  {dry && <small>Simulated</small>}
                </td>
                <td className="num">
                  {r.measured} of {r.posts}
                </td>
                <td className="num">{r.views === null ? "Pending" : count(r.views)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function SlotSwitch({ group: { brand, enabled } }: { group: Results }) {
  return (
    <form action={resultSlots} className="result-setting">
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
    </form>
  );
}

/** Latest confirmed posts, compared only with peers in the same mode, brand and platform. */
export async function ResultsScreen({ slug }: { slug?: string }) {
  const { clock, mode, db } = await runtime();
  const now = clock.now();
  const dry = mode === "dry_run";
  const all = await brands();
  const selected = all.find((b) => b.slug === slug);
  const groups = await Promise.all(
    (selected ? [selected] : all).map((b) => readResults(db, b, mode, now)),
  );
  const rows = groups
    .flatMap((g) => g.posts.map((p) => ({ g, p })))
    .sort((a, b) => b.p.publishedAt.localeCompare(a.p.publishedAt));
  const above = rows.filter(({ p }) => p.multiple !== null && p.multiple > 1).length;
  const below = rows.filter(({ p }) => p.multiple !== null && p.multiple < 1).length;
  const comparable = rows.filter(({ p }) => p.multiple !== null).length;
  return (
    <div className="screen results">
      <Snapshot at={now.toISOString()} />
      <PageHeader
        title="Results"
        meta={
          <>
            {!!rows.length && (
              <nav className="result-jumps" aria-label="Jump to results">
                <a href="#daily">By day</a>
                <a href="#weekly">By week</a>
                <a href="#slots">Slot settings</a>
              </nav>
            )}
            <UpdatedAgo />
          </>
        }
        summary={
          comparable ? (
            <>
              <b>{count(above)} above</b> the brand median, <b>{count(below)} below</b>
              {comparable > above + below && `, ${comparable - above - below} at the median`}.{" "}
              {comparable} of {rows.length} posts compared on the same platform at the same age.
            </>
          ) : (
            "Comparisons need 10 posts from the same brand and platform at the same checkpoint."
          )
        }
      />
      <BrandTabs path="/results" brands={all} selected={selected?.slug} />
      {rows.length ? (
        <>
          <div className="result-list" key={selected?.slug ?? "all"}>
            {comparable > 0 && comparable < rows.length && (
              <label className="result-filter">
                <input type="checkbox" /> Show only posts with a comparison
              </label>
            )}
            <div className="result-grid result-head" aria-hidden="true">
              <span>Post · newest first</span>
              <span>Reading</span>
              <span>Views</span>
              <span>Views / hour</span>
              <span>vs median</span>
            </div>
            <ol role="list">
              {rows.map(({ p, g }) => {
                const cover = g.covers.get(p.publicationId);
                const zone = g.brand.profile.timezone;
                return (
                  <li
                    key={p.publicationId}
                    className="result-grid"
                    data-unranked={p.multiple === null || undefined}
                  >
                    <div className="result-post">
                      <div className="thumb">
                        {cover ? (
                          <img src={`/media/${cover}?size=row`} loading="lazy" alt="" />
                        ) : (
                          <span>No cover</span>
                        )}
                      </div>
                      <div>
                        <h3>{p.title}</h3>
                        <div className="result-info">
                          <Platform platform={p.platform} label={false} />
                          {platformName(p.platform)} ·{" "}
                          <time dateTime={p.publishedAt} title={stamp(p.publishedAt, zone)}>
                            {age(p.publishedAt, now)}
                          </time>
                          {!selected && " · " + g.brand.name}
                          {dry && " · Simulated"}
                        </div>
                        <span className="sub">
                          {slotWords[p.slotRule]}
                          {p.slotSample !== null && ` · ${p.slotSample} posts`}
                        </span>
                      </div>
                    </div>
                    <div className="result-reading">
                      {p.capturedAt ? (
                        <time dateTime={p.capturedAt} title={stamp(p.capturedAt, zone)}>
                          Read {age(p.capturedAt, now)}
                        </time>
                      ) : (
                        "Awaiting reading"
                      )}
                    </div>
                    <div className="figure">
                      <small>Views</small>
                      {p.views === null ? "Pending" : count(p.views)}
                    </div>
                    <div className="figure">
                      <small>Views / hour</small>
                      {p.viewsPerHour === null
                        ? p.views === null
                          ? "Pending"
                          : "Unavailable"
                        : p.viewsPerHour > 0 && p.viewsPerHour < 0.01
                          ? "<0.01"
                          : count(Number(p.viewsPerHour.toFixed(2)))}
                    </div>
                    <div>
                      <small>vs median</small>
                      <Comparison post={p} group={g} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          <p className="note">
            Hourly rates use the change since the previous reading or publication. Totals group the
            latest counts by local publication date. Weeks start on Monday.
          </p>
          <div className="result-totals">
            <Totals groups={groups} dry={dry} period="daily" />
            <Totals groups={groups} dry={dry} period="weekly" />
          </div>
        </>
      ) : (
        <EmptyState title={dry ? "No confirmed simulated posts" : "No confirmed posts"}>
          Posts appear here after the platform confirms publication.
        </EmptyState>
      )}
      {!!groups.length && (
        <Section id="slots" title="Choose slots from results">
          <p className="note">
            Use past seven-day views to choose among configured times for new bookings. Existing
            bookings stay in place.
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
