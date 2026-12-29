import "./autopilot.css";
import Link from "next/link";
import { readResearch, type Brand } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { age, count, sourceWords, stamp } from "../../ui/format";
import { EmptyState, Status } from "../../ui/parts";
import { failure } from "../../ui/failure";
import { Reason } from "../../ui/reason";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import type { Tone } from "../../ui/tone";
import { ideasTitle, verdictWords, type Research } from "./model";

type Query = Record<string, string | undefined>;

const SOURCE_TONE: Record<string, Tone> = {
  "New items": "done",
  "No new items": "neutral",
  "No successful check today": "pending",
  Unavailable: "danger",
  "Not configured": "neutral",
};

/** Research's day for one brand, as a tone and a few words. */
function runWords(run: Research["run"]): [Tone, string] {
  if (!run) return ["neutral", "Not run yet today"];
  // A run that stopped early is over too, and is stored as done.
  if (run.stop) return ["danger", "Stopped early. " + failure(run.stop).said];
  return run.status === "done" ? ["done", "Done"] : ["working", "Running"];
}

const RANK = ["approved", "shortlisted", "pending", "rejected"];
const PAGE = 10;

/**
 * Autopilot: what research found today, best first, with the editor's verdict. Whether every
 * source answered is one line, and the counts behind it open on demand.
 */
export async function AutopilotScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const data = await Promise.all(
    brands.map(async (b) => ({ brand: b, ...(await readResearch(rt.db, b, now)) })),
  );
  const sources = data.flatMap((d) => d.sources);
  const read = sources.reduce((n, s) => n + s.read, 0);
  const answered = new Set(sources.filter((s) => s.success).map((s) => s.source)).size;
  const kinds = [...new Set(sources.map((s) => s.source))]
    .map((source) => {
      const same = sources.filter((s) => s.source === source);
      return {
        source,
        read: same.reduce((n, s) => n + s.read, 0),
        fresh: same.reduce((n, s) => n + s.fresh, 0),
        used: same.some((s) => s.status !== "Not configured"),
        down: same.some((s) => s.status === "Unavailable"),
      };
    })
    .filter((k) => k.used);
  const ran = data.filter((d) => d.run).length;
  const waiting = brands.length - ran;
  const down = data.flatMap((d) =>
    d.sources
      .filter((s) => s.status === "Unavailable")
      .map((s) => ({ brand: d.brand, source: s.source, last: s.last })),
  );

  const ideas = data
    .flatMap((d) => {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: d.brand.profile.timezone });
      return d.ideas.map((i) => ({
        ...i,
        brand: d.brand,
        run: d.run,
        today: day.format(i.ruled ?? i.seen) === d.day,
      }));
    })
    .sort(
      (a, b) =>
        Number(b.today) - Number(a.today) ||
        RANK.indexOf(a.verdict) - RANK.indexOf(b.verdict) ||
        (b.score ?? 0) - (a.score ?? 0),
    );
  const ruled = ideas.filter((i) => i.today && i.ruled);
  const approved = ruled.filter((i) => i.verdict === "approved").length;
  const show = Math.max(PAGE, Math.floor(Number(query.show)) || 0);
  const more = new URLSearchParams({
    ...(selected && { brand: selected.slug }),
    show: String(show + PAGE * 2),
  });

  return (
    <div className="screen autopilot">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Autopilot"
        path="/autopilot"
        brands={all}
        selected={selected?.slug}
        title={ideasTitle({ ruled: ruled.length, read, runs: data.map((d) => d.run) })}
      >
        {read > 0 &&
          `From ${count(read)} items read in ${answered} ${answered === 1 ? "source" : "sources"}. `}
        {ruled.length > 0 && `The editor approved ${count(approved)}. `}
        {waiting > 0 &&
          (brands.length === 1
            ? "It runs once a day by itself while the worker is on. "
            : `${waiting} of ${brands.length} brands still to come; research runs once a day by itself. `)}
        {rt.sources === "fixture" && "Reading recorded samples, not the live web."}
      </ScreenHeader>

      {kinds.length > 0 && (
        <ul className="reading" role="list" aria-label="Read today, by source">
          {kinds.map((k) => (
            <li key={k.source} data-down={k.down || undefined}>
              <span>{sourceWords(k.source)}</span>
              <b className="figure">{count(k.read)}</b>
              <small>{k.fresh ? `read, ${count(k.fresh)} new` : "read today"}</small>
            </li>
          ))}
        </ul>
      )}

      {down.length > 0 && (
        <ul className="down" role="list" aria-label="Sources that did not answer">
          {down.map((d) => (
            <li key={d.brand.id + d.source}>
              <Status tone="danger">
                {sourceWords(d.source)} did not answer for {d.brand.name}. Last answer:{" "}
                {age(d.last, now)}.
              </Status>
            </li>
          ))}
        </ul>
      )}

      {ideas.length ? (
        <section aria-labelledby="ideas">
          <h2 id="ideas" className="ideas-title">
            {ideas[0]!.today ? "Best first" : "Latest ideas"}
          </h2>
          <ol className="ideas" role="list">
            {ideas.slice(0, show).map((i) => {
              const [tone, said] = verdictWords(i, i);
              return (
                <li key={i.id}>
                  <div>
                    <h3>{i.title}</h3>
                    {i.reason && <Reason text={i.reason} />}
                    <small>
                      {!selected && i.brand.name + " · "}
                      {sourceWords(i.source)}
                      {!i.today && " · " + stamp(i.seen, i.brand.profile.timezone)}
                    </small>
                  </div>
                  <Status tone={tone}>{said}</Status>
                </li>
              );
            })}
          </ol>
          {ideas.length > show && (
            <Link className="btn" href={`/autopilot?${more.toString()}`} scroll={false}>
              Show more
            </Link>
          )}
        </section>
      ) : (
        <EmptyState title="No ideas yet">
          They appear here after the first research run. The editor picks the good ones, and only
          those that need you reach Today.
        </EmptyState>
      )}

      <details className="disclosure">
        <summary>What each source gave</summary>
        <div className="sources">
          {data.map((d) => (
            <BrandSources key={d.brand.id} {...d} now={now} />
          ))}
        </div>
      </details>
    </div>
  );
}

/** One brand's sources today: answered or not, and how much each gave. */
function BrandSources({ brand: b, sources, run, now }: Research & { brand: Brand; now: Date }) {
  const [tone, words] = runWords(run);
  return (
    <div>
      <h3>
        {b.name} <Status tone={tone}>{words}</Status>
      </h3>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Source</th>
              <th>Today</th>
              <th className="num">Read</th>
              <th className="num">New</th>
              <th className="wide-only">Last answered</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((p) => (
              <tr key={p.source}>
                <th scope="row">{sourceWords(p.source)}</th>
                <td>
                  <Status tone={SOURCE_TONE[p.status] ?? "neutral"}>{p.status}</Status>
                </td>
                <td className="num">{count(p.read)}</td>
                <td className="num">{count(p.fresh)}</td>
                <td className="muted wide-only">{age(p.last, now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
