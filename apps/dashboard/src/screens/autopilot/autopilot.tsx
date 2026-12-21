import "./autopilot.css";
import Link from "next/link";
import { readResearch, type Brand } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { age, count, label, sourceWords, stamp } from "../../ui/format";
import { EmptyState, PageHeader, Section, Status } from "../../ui/parts";
import { Snapshot, UpdatedAgo } from "../../ui/shell-client";
import type { Tone } from "../../ui/tone";

type Query = Record<string, string | undefined>;

const VERDICT: Record<string, [Tone, string]> = {
  approved: ["done", "Approved"],
  shortlisted: ["pending", "Shortlisted"],
  pending: ["neutral", "Waiting"],
  rejected: ["neutral", "Passed on"],
};
const SOURCE_TONE: Record<string, Tone> = {
  "New items": "done",
  "No new items": "neutral",
  "No successful check today": "pending",
  Unavailable: "danger",
  "Not configured": "neutral",
};

type Research = Awaited<ReturnType<typeof readResearch>>;

/** Research's day for one brand, as a tone and a few words. */
function runWords(run: Research["run"]): [Tone, string] {
  if (!run) return ["neutral", "Not run yet today"];
  if (["done", "completed"].includes(run.status)) return ["done", "Done"];
  if (run.status === "failed") return ["danger", "Stopped" + (run.stop ? ": " + run.stop : "")];
  return ["working", "Running"];
}

/** The sources that did not answer, named; or that all of them did. */
function sourceHealth(sources: Research["sources"]): [Tone, string] {
  const used = sources.filter((s) => s.status !== "Not configured");
  const down = used.filter((s) => s.status === "Unavailable");
  const silent = used.filter((s) => s.status === "No successful check today");
  if (!down.length && !silent.length) return ["done", `All ${used.length} answered`];
  // Name up to two sources; past that, count them so the line stays one line.
  const say = (list: typeof used, what: string) =>
    list.length > 2
      ? `${list.length} sources ${what}`
      : list.map((s) => sourceWords(s.source) + " " + what);
  const parts = [
    ...[say(down, "unavailable")].flat(),
    ...[say(silent, "not checked yet")].flat(),
  ].filter(Boolean);
  return [down.length ? "danger" : "pending", parts.join(", ")];
}

/**
 * Autopilot: is research reading its sources and finding ideas, per brand. All brands read as one
 * table; one brand opens its sources and every idea found so far with the editor's verdict.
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
  const read = data.reduce((n, d) => n + d.sources.reduce((m, s) => m + s.read, 0), 0);
  const fresh = data.reduce((n, d) => n + d.sources.reduce((m, s) => m + s.fresh, 0), 0);
  const ran = data.filter((d) => d.run).length;
  const waiting = brands.length - ran;

  return (
    <div className="screen autopilot">
      <Snapshot at={now.toISOString()} />
      <PageHeader
        title="Autopilot"
        summary={
          <>
            Research read <b className="figure">{count(read)}</b> items today and found{" "}
            <b className="figure">{count(fresh)}</b> new.{" "}
            {waiting === 0
              ? brands.length === 1
                ? "It has run today."
                : "Every brand has run today."
              : brands.length === 1
                ? "It has not run yet today."
                : `${ran} of ${brands.length} brands have run today.`}
          </>
        }
        meta={
          <>
            {rt.sources === "fixture" && <span className="faint">Reading recorded samples</span>}
            <UpdatedAgo />
          </>
        }
      />
      <BrandTabs path="/autopilot" brands={all} selected={selected?.slug} />
      {waiting > 0 && (
        <p className="autopilot-when">
          Research runs by itself once a day for each brand while the worker is on, and new ideas go
          to the editor, then to Today. Nothing here needs you unless a source stays unavailable.
        </p>
      )}
      {selected ? (
        data.map((d) => <BrandResearch key={d.brand.id} {...d} now={now} />)
      ) : (
        <div className="table-wrap">
          <table className="table research">
            <thead>
              <tr>
                <th>Brand</th>
                <th>Research today</th>
                <th className="num wide-only">Read</th>
                <th className="num wide-only">New</th>
                <th>Sources</th>
                <th className="num wide-only">Ideas so far</th>
              </tr>
            </thead>
            <tbody>
              {data.map(({ brand: b, sources, ideas, run }) => {
                const [runTone, runText] = runWords(run);
                const [srcTone, srcText] = sourceHealth(sources);
                return (
                  <tr key={b.id}>
                    <th scope="row">
                      <Link
                        className="link-quiet"
                        href={"/autopilot?brand=" + encodeURIComponent(b.slug)}
                      >
                        {b.name}
                      </Link>
                    </th>
                    <td>
                      <Status tone={runTone}>{runText}</Status>
                    </td>
                    <td className="num wide-only">
                      {count(sources.reduce((m, s) => m + s.read, 0))}
                    </td>
                    <td className="num wide-only">
                      {count(sources.reduce((m, s) => m + s.fresh, 0))}
                    </td>
                    <td>
                      <Status tone={srcTone}>{srcText}</Status>
                    </td>
                    <td className="num wide-only">{count(ideas.length)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** One brand: each source's day, then every idea found so far. */
function BrandResearch({
  brand: b,
  sources,
  ideas,
  run,
  now,
}: Research & { brand: Brand; now: Date }) {
  const [runTone, runText] = runWords(run);
  return (
    <>
      <Section
        title={<h2>Sources today</h2>}
        aside={<Status tone={runTone}>Research {runText.toLowerCase()}</Status>}
      >
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Today</th>
                <th className="num">Read</th>
                <th className="num">New</th>
                <th className="num">Seen before</th>
                <th>Last answered</th>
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
                  <td className="num">{count(p.refreshed)}</td>
                  <td className="muted">{age(p.last, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section
        title={<h2>Every idea so far</h2>}
        aside={<span className="figure">{count(ideas.length)}</span>}
      >
        {ideas.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>First seen</th>
                  <th>Headline</th>
                  <th>Source</th>
                  <th className="num">Score</th>
                  <th>Editor</th>
                </tr>
              </thead>
              <tbody>
                {ideas.map((i) => {
                  const [tone, said] = VERDICT[i.verdict] ?? ["neutral", label(i.verdict)];
                  return (
                    <tr key={i.id}>
                      <td className="figure nowrap muted">{stamp(i.seen, b.profile.timezone)}</td>
                      <th scope="row">
                        {i.title}
                        <small>{i.reason || "No reason recorded"}</small>
                      </th>
                      <td className="nowrap muted">{sourceWords(i.source)}</td>
                      <td className="num">{i.score?.toFixed(2) ?? "—"}</td>
                      <td className="nowrap">
                        <Status tone={tone}>{said}</Status>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No ideas yet">
            They appear here after the first research run for {b.name}.
          </EmptyState>
        )}
      </Section>
    </>
  );
}
