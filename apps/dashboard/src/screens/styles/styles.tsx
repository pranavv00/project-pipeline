import "./styles.css";
import { listBrandStyles, listStyles, readPerformance } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { stylePreview } from "../../../../../packages/render/src/samples";
import { loadTokens } from "../../../../../packages/render/src/tokens";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { compact, label, words } from "../../ui/format";
import { platformName } from "../../ui/icons";
import { PageHeader } from "../../ui/parts";
import { Snapshot } from "../../ui/shell-client";
import { Sample } from "./sample";

type Query = Record<string, string | undefined>;

/**
 * Styles: each video format with a playable sample in a brand's own tokens, its shape (length,
 * beats, captions, components) and what it has done live in the last 30 days.
 */
export async function StylesScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db } = rt;
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const styles = await listStyles(db);
  const performance = await readPerformance(db, now);
  const adopted = await Promise.all(
    brands.map(async (brand) => ({ brand, styles: await listBrandStyles(db, brand.id) })),
  );
  const used = styles.filter((s) =>
    adopted.some((a) => a.styles.some((x) => x.id === s.id)),
  ).length;

  return (
    <div className="screen styles">
      <Snapshot at={now.toISOString()} />
      <PageHeader
        title="Styles"
        summary={
          <>
            <b className="figure">{styles.length}</b> formats, <b className="figure">{used}</b> in
            use
            {selected ? " by " + selected.name : ""}. Samples use fictional figures.
          </>
        }
      />
      <BrandTabs path="/styles" brands={all} selected={selected?.slug} />
      <ol className="style-list" role="list">
        {styles.map((s) => {
          const owners = adopted.filter((a) => a.styles.some((style) => style.id === s.id));
          const brand = owners[0]?.brand;
          const spec = s.spec;
          const stats = performance.filter(
            (p) => p.style_id === s.id && brands.some((b) => b.id === p.brand_id),
          );
          let input: ReturnType<typeof stylePreview> | null;
          try {
            input = stylePreview(
              spec,
              loadTokens(brand?.profile.designTokens ?? "demo"),
              spec.aspects.includes("9:16") ? "9:16" : spec.aspects[0]!,
              brand?.language,
            );
          } catch {
            input = null;
          }
          return (
            <li key={s.id} className="style">
              <div className="style-sample">
                {input ? (
                  <Sample input={input} name={s.name} />
                ) : (
                  <div className="sample-missing">No sample for this token set.</div>
                )}
              </div>
              <div className="style-body">
                <p className="style-meta">
                  {spec.format === "short"
                    ? "Short"
                    : spec.format === "long"
                      ? "Long"
                      : label(spec.format)}
                  {" · "}
                  {owners.length === all.length && all.length > 1
                    ? "every brand"
                    : owners.map((o) => o.brand.name).join(", ") || "no brand yet"}
                </p>
                <h2>{s.name}</h2>
                <p className="style-desc">{s.description}</p>
                <p className="style-shape">
                  <span className="figure">
                    {spec.lengthSec.min}–{spec.lengthSec.max}
                  </span>{" "}
                  seconds, {spec.aspects.map(shapeWords).join(" and ")}, {words(spec.captionStyle)}{" "}
                  captions.
                </p>
                <details className="disclosure">
                  <summary>How it is built</summary>
                  <dl className="style-facts">
                    <div>
                      <dt>Pacing</dt>
                      <dd>{spec.pacing}</dd>
                    </div>
                    <div>
                      <dt>Parts</dt>
                      <dd>{spec.components.map(words).join(", ")}</dd>
                    </div>
                    <div>
                      <dt>Titles</dt>
                      <dd className="figure">{spec.titlePattern}</dd>
                    </div>
                  </dl>
                  <ol className="beats" role="list">
                    {spec.beats.map((beat) => (
                      <li key={beat.name}>
                        <span className="beat-share figure">{Math.round(beat.share * 100)}%</span>
                        <b>{beat.name}</b>
                        <span>{beat.purpose}</span>
                      </li>
                    ))}
                  </ol>
                  {spec.notes && <p className="style-pattern">{spec.notes}</p>}
                </details>
                <div className="style-results">
                  {!stats.length ? (
                    <span className="faint">
                      No live results yet. They appear here after its first real posts are measured.
                    </span>
                  ) : (
                    <ul role="list">
                      {stats.map((p) => (
                        <li key={JSON.stringify(p)}>
                          <b className="figure">{compact(p.views)}</b> mean views at {p.checkpoint}{" "}
                          · {platformName(p.platform)} · {p.name}
                          <span className="faint">
                            {" "}
                            · {p.videos} videos · {p.style_version ?? "version unknown"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "vertical" for 9:16, "wide" for 16:9. */
function shapeWords(aspect: string) {
  return aspect === "9:16" ? "vertical" : aspect === "16:9" ? "wide" : aspect;
}
