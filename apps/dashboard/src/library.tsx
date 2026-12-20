import {
  listBrandStyles,
  listStyles,
  readPerformance,
  readResearch,
  type Brand,
  type Db,
} from "@studio/db";
import { stylePreview } from "../../../packages/render/src/samples";
import { loadTokens } from "../../../packages/render/src/tokens";
import { age, stamp, words } from "./format";
import { Preview } from "./preview";

interface Props {
  brands: Brand[];
  db: Db;
  now: Date;
}
/** Pair each format with its adopted brand tokens and published evidence. */
export async function Styles({ brands, db, now }: Props) {
  const styles = await listStyles(db),
    performance = await readPerformance(db, now);
  const adopted = await Promise.all(
    brands.map(async (brand) => ({ brand, styles: await listBrandStyles(db, brand.id) })),
  );
  return (
    <div className="library">
      {styles.map((s) => {
        const owners = adopted.filter((a) => a.styles.some((style) => style.id === s.id));
        const brand = owners[0]?.brand;
        const spec = s.spec;
        const stats = performance.filter(
          (p) => p.style_id === s.id && brands.some((b) => b.id === p.brand_id),
        );
        let input;
        try {
          input = stylePreview(
            spec,
            loadTokens(brand?.profile.designTokens ?? "demo"),
            spec.aspects[0]!,
            brand?.language,
          );
        } catch {
          input = null;
        }
        return (
          <article key={s.id}>
            <small>
              {owners.map((o) => o.brand.name).join(" · ") || "Not adopted"} · {spec.format}
            </small>
            <h2>{s.name}</h2>
            <p>{s.description}</p>
            <small>Sample preview · fictional figures</small>
            <div className="sample">
              {input ? <Preview input={input} /> : <p>Preview unavailable for this token set.</p>}
            </div>
            <p>
              {spec.aspects.join(" / ")} · {spec.lengthSec.min}–{spec.lengthSec.max}s ·{" "}
              {words(spec.captionStyle)} captions
            </p>
            <p>{spec.pacing}</p>
            <details>
              <summary>Beats and title pattern</summary>
              {spec.beats.map((beat) => (
                <p key={beat.name}>
                  <b>
                    {beat.name} · {Math.round(beat.share * 100)}%
                  </b>{" "}
                  {beat.purpose}
                </p>
              ))}
              <p>{spec.titlePattern}</p>
              {spec.notes}
            </details>
            <h3>Components</h3>
            {spec.components.map(words).join(" · ")}
            <h3>Live results · 30 days</h3>
            {!stats.length && "No measured live posts."}
            {stats.map((p) => (
              <p key={JSON.stringify(p)}>
                {p.name} · {p.platform} · {p.style_version ?? "Version unknown"} · {p.checkpoint} ·{" "}
                {p.views} mean views across {p.videos} videos
              </p>
            ))}
          </article>
        );
      })}
    </div>
  );
}

/** Keep today's source totals separate from the all-time editorial feed. */
export async function Autopilot({ brands, db, now }: Props) {
  return Promise.all(
    brands.map(async (b) => {
      const { sources, ideas, day, run } = await readResearch(db, b, now);
      return (
        <section key={b.id}>
          <h2>
            {b.name} · {day}
          </h2>
          <p>
            Research {run?.status ?? "has not run today"} {run?.stop}
            {!run && (
              <small>
                It runs once per brand per day from the worker, or now with{" "}
                <code>pnpm studio research --brand {b.slug}</code>.
              </small>
            )}
          </p>
          <div className="sources">
            {sources.map((p) => (
              <article key={p.source}>
                <strong>{words(p.source)}</strong>
                <h2>{p.read} read</h2>
                {p.fresh} new · {p.refreshed} refreshed
                <p className={p.success && p.status !== "Unavailable" ? "ok" : "warn"}>
                  {p.status}
                </p>
                <small>Last success · {age(p.last, now)}</small>
              </article>
            ))}
          </div>
          <h2>Ideas · all dates ({ideas.length})</h2>
          {!ideas.length && <p>No ideas yet. They appear here after the first research run.</p>}
          {!!ideas.length && (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>First seen</th>
                    <th>Source</th>
                    <th>Headline</th>
                    <th>Score</th>
                    <th>Verdict</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {ideas.map((i) => (
                    <tr key={i.id}>
                      <td>{stamp(i.seen, b.profile.timezone)}</td>
                      <td>{words(i.source)}</td>
                      <td>{i.title}</td>
                      <td>{i.score?.toFixed(2) ?? "—"}</td>
                      <td>
                        {i.verdict}
                        <small>{i.state && words(i.state)}</small>
                      </td>
                      <td>{i.reason || "No reason recorded"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      );
    }),
  );
}
