import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { PublishMode } from "@studio/core";
import { listStyles, observations, readLearning, type Brand, type Db } from "@studio/db";
// Imported by path so the Next bundle does not pull in the Temporal worker.
import { noteFolder } from "@studio/workflows/brain";
import { slotAdvice } from "@studio/workflows/report";
import { root } from "../../runtime";
import { count, stamp, words } from "../../ui/format";
import { platformName } from "../../ui/icons";
import { Dot } from "../../ui/parts";
import { Prose } from "../../ui/prose";

const checkpoints = ["24h", "72h", "7d"] as const;

/** The newest weekly report the CLI saved for this brand and mode, if any. */
async function latestReport(slug: string, mode: PublishMode) {
  const folder = join(noteFolder(resolve(root, "brain"), slug, mode), "reports");
  const files = await readdir(folder).catch(() => [] as string[]);
  const latest = files
    .filter((f) => /^\d{4}-W\d{2}\.md$/.test(f))
    .sort()
    .at(-1);
  return latest
    ? { week: latest.slice(0, -3), body: await readFile(join(folder, latest), "utf8") }
    : undefined;
}

/** A lesson as a sentence for people: style and platform names spelled right, figures grouped. */
const plain = (statement: string, styles: Map<string, string>) =>
  statement
    .replace(/\(([a-z0-9-]+)\)/g, (whole, id: string) =>
      styles.has(id) ? `(${styles.get(id)})` : whole,
    )
    .replace(/\byoutube\b/g, "YouTube")
    .replace(/\binstagram\b/g, "Instagram")
    .replace(/\d{4,}/g, (n) => count(Number(n)));

/**
 * What measuring and learning stored for each brand, read in the server's publish mode only.
 * Each brand says what holds now, its newest lesson per platform; everything behind it opens on
 * demand. In dry run the first line says so, and nothing here is ever called live performance.
 */
export async function Learning({
  brands,
  db,
  mode,
  now,
}: {
  brands: Brand[];
  db: Db;
  mode: PublishMode;
  now: Date;
}) {
  const live = mode === "live";
  const styles = new Map((await listStyles(db)).map((s) => [s.id, s.name]));
  return (
    <>
      {!live && (
        <p className="note" role="note">
          <Dot tone="neutral" />
          <span>
            Dry run: every figure here comes from simulated platforms, not real viewers. Real
            results appear here once Studio publishes for real.
          </span>
        </p>
      )}
      {await Promise.all(
        brands.map(async (brand) => {
          const zone = brand.profile.timezone;
          const scope = { brandId: brand.id, mode };
          const [data, mature, report] = await Promise.all([
            readLearning(db, brand.id, mode, now),
            observations(db, scope, "7d"),
            latestReport(brand.slug, mode),
          ]);
          const advice = (["youtube", "instagram"] as const).map((p) =>
            slotAdvice(
              mature.filter((r) => r.captured <= now),
              scope,
              p,
              zone,
            ),
          );
          const open = data.experiments.filter((e) => !e.finished_at);
          const done = data.experiments.filter((e) => e.finished_at);
          const heard = new Set<string | null>();
          const current = data.lessons.filter(
            (l) => !heard.has(l.platform) && heard.add(l.platform),
          );
          const earlier = data.lessons.filter((l) => !current.includes(l));
          return (
            <section className="learning" key={brand.id}>
              <h2>{brand.name}</h2>
              {!current.length && (
                <p className="faint">
                  Nothing yet. A lesson needs ten measured videos behind it
                  {data.posts.length > 0 && `; ${data.posts.length} posts are measured so far`}.
                </p>
              )}
              <ul className="lessons" role="list">
                {current.map((l) => (
                  <li key={l.id}>
                    {plain(l.statement, styles)}
                    <small>
                      {l.evidence_count} videos of evidence · {stamp(l.created_at, zone)}
                    </small>
                  </li>
                ))}
              </ul>
              <details className="disclosure">
                <summary>Everything behind it</summary>
                <div className="learning-body">
                  <div className="learning-col">
                    {earlier.length > 0 && (
                      <>
                        <h3>Earlier lessons</h3>
                        <ul className="learning-list" role="list">
                          {earlier.map((l) => (
                            <li key={l.id}>
                              {plain(l.statement, styles)}
                              <small>{stamp(l.created_at, zone)}</small>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    <h3>Posting-time advice</h3>
                    <ul className="learning-list" role="list">
                      {advice.map((a) => (
                        <li key={a}>{plain(a, styles)}</li>
                      ))}
                    </ul>
                    <h3>Experiments</h3>
                    {!data.experiments.length && <p className="faint">No experiments started.</p>}
                    <ul className="learning-list" role="list">
                      {[...open, ...done].map((e) => (
                        <li key={e.id}>
                          {platformName(e.platform)} · {words(e.variable)} on {e.metric} ·{" "}
                          {e.arms.map((a) => `${a.label} (${a.videos.length})`).join(" vs ")}
                          <small>
                            {e.finished_at
                              ? `Finished ${stamp(e.finished_at, zone)} · ${e.result?.winner ?? "tied"}${e.result?.winner ? " led" : ""}`
                              : `Open since ${stamp(e.started_at, zone)}`}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="learning-col">
                    <h3>Weekly report {report && "· " + report.week}</h3>
                    {report ? (
                      <details className="disclosure">
                        <summary>Read the report</summary>
                        <Prose text={report.body} skipTitle />
                      </details>
                    ) : (
                      <p className="faint">No weekly report saved for {brand.name} yet.</p>
                    )}
                    <h3>
                      Measurements · {data.posts.length} confirmed{" "}
                      {data.posts.length === 1 ? "post" : "posts"}
                    </h3>
                    {data.posts.length ? (
                      <details className="disclosure">
                        <summary>
                          Views, likes and comments at 24 hours, 72 hours and 7 days
                        </summary>
                        <div className="table-wrap">
                          <table className="table">
                            <thead>
                              <tr>
                                <th>Video</th>
                                {checkpoints.map((c) => (
                                  <th key={c} className="num">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {data.posts.map((p) => (
                                <tr key={p.id}>
                                  <th scope="row">
                                    {p.topic}
                                    <small>
                                      {platformName(p.platform)} · {stamp(p.published_at, zone)} ·{" "}
                                      {p.style_version ?? "version unknown"}
                                    </small>
                                  </th>
                                  {checkpoints.map((c) => {
                                    const r = p.readings[c];
                                    return (
                                      <td key={c} className="num">
                                        {r ? (
                                          r.stats.views != null ? (
                                            count(r.stats.views)
                                          ) : (
                                            "—"
                                          )
                                        ) : (
                                          <span className="faint">Not yet</span>
                                        )}
                                        {r && (
                                          <small>
                                            {r.stats.likes ?? "—"} likes · {r.stats.comments ?? "—"}{" "}
                                            comments
                                          </small>
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    ) : (
                      <p className="faint">
                        No confirmed posts yet. Readings start 24 hours after a post goes public.
                      </p>
                    )}
                  </div>
                </div>
              </details>
            </section>
          );
        }),
      )}
    </>
  );
}
