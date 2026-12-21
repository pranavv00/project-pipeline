import "./styles.css";
import { LOOKS } from "@studio/core";
import { listBrandStyles, listStyles, readPerformance } from "@studio/db";
import { stylePreview } from "@studio/render/samples";
import { loadTokens } from "@studio/render/tokens";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { compact, label, words } from "../../ui/format";
import { platformName } from "../../ui/icons";
import { Section } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { posterScene } from "./frame";
import { StyleTile } from "./sample";

type Query = Record<string, string | undefined>;

/**
 * Styles: a gallery of every video format, the ones in use first. A tile opens its sample, playing
 * large, with how it is built and what it has done live. The looks for the operator's own footage
 * follow as a short list.
 */
export async function StylesScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db } = rt;
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const [styles, performance, adopted] = await Promise.all([
    listStyles(db),
    readPerformance(db, now),
    Promise.all(
      brands.map(async (brand) => ({ brand, styles: await listBrandStyles(db, brand.id) })),
    ),
  ]);
  const shown = new Set<string>();
  const tiles = styles
    .map((style) => ({
      style,
      owners: adopted.filter((a) => a.styles.some((s) => s.id === style.id)).map((a) => a.brand),
    }))
    .sort((a, b) => Number(!a.owners.length) - Number(!b.owners.length))
    .map((tile) => {
      const { spec } = tile.style;
      const brand = tile.owners[0];
      try {
        const input = stylePreview(
          spec,
          loadTokens(brand?.profile.designTokens ?? "demo"),
          spec.aspects.includes("9:16") ? "9:16" : spec.aspects[0]!,
          brand?.language,
        );
        return { ...tile, input, scene: posterScene(input.scenes, shown) };
      } catch {
        return { ...tile, input: null, scene: 0 };
      }
    });
  const used = tiles.filter((t) => t.owners.length);
  const unused = tiles.filter((t) => !t.owners.length);

  const gallery = (list: typeof tiles) => (
    <ul className="style-gallery" role="list">
      {list.map(({ style: s, owners, input, scene }) => {
        const { spec } = s;
        const stats = performance.filter(
          (p) => p.style_id === s.id && brands.some((b) => b.id === p.brand_id),
        );
        const kind = spec.format === "short" ? "Short" : label(spec.format);
        return (
          <li key={s.id}>
            <StyleTile
              input={input}
              scene={scene}
              name={s.name}
              line={
                owners.length === all.length && all.length > 1
                  ? kind + " · every brand"
                  : [kind, ...owners.map((o) => o.name)].join(" · ")
              }
            >
              <p className="style-desc">{s.description}</p>
              <dl className="style-facts">
                <div>
                  <dt>Length</dt>
                  <dd>
                    {spec.lengthSec.min} to {spec.lengthSec.max} seconds
                  </dd>
                </div>
                <div>
                  <dt>Shape</dt>
                  <dd>{spec.aspects.map(shapeWords).join(" and ")}</dd>
                </div>
                <div>
                  <dt>Captions</dt>
                  <dd>{words(spec.captionStyle)}</dd>
                </div>
                <div>
                  <dt>Results</dt>
                  <dd>
                    {stats.length ? (
                      <ul role="list">
                        {stats.map((p) => (
                          <li key={JSON.stringify(p)}>
                            <b className="figure">{compact(p.views)}</b> views on average at{" "}
                            {p.checkpoint}, {platformName(p.platform)}, {p.name}
                            <small className="faint">
                              {" "}
                              {p.videos} videos, {p.style_version ?? "version unknown"}
                            </small>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      "None yet. They follow its first real posts."
                    )}
                  </dd>
                </div>
              </dl>
              <details className="disclosure">
                <summary>How it is built</summary>
                <p className="style-note">{spec.pacing}</p>
                <ol className="beats" role="list">
                  {spec.beats.map((beat) => (
                    <li key={beat.name}>
                      <span className="figure faint">{Math.round(beat.share * 100)}%</span>
                      <span>
                        <b>{beat.name}</b> {beat.purpose}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="style-note">Uses {spec.components.map(words).join(", ")}.</p>
                {spec.notes && <p className="style-note">{spec.notes}</p>}
              </details>
              <p className="faint style-note">The sample uses made-up figures.</p>
            </StyleTile>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="screen styles">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Styles"
        path="/styles"
        brands={all}
        selected={selected?.slug}
        title={
          used.length
            ? `${used.length} ${used.length === 1 ? "style" : "styles"} in use`
            : "No style in use yet"
        }
      >
        Press one to watch it.
      </ScreenHeader>
      {used.length > 0 && gallery(used)}
      {unused.length > 0 && <Section title="Ready, not used yet">{gallery(unused)}</Section>}
      <Section title="Looks for your own footage">
        <p className="note">When you give Studio a clip you filmed, it edits it in one of these.</p>
        <ul className="looks" role="list">
          {Object.entries(LOOKS).map(([id, look]) => (
            <li key={id}>
              <b>{label(id)}</b>
              <span>{look.summary}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

/** "vertical" for 9:16, "wide" for 16:9. */
function shapeWords(aspect: string) {
  return aspect === "9:16" ? "vertical" : aspect === "16:9" ? "wide" : aspect;
}
