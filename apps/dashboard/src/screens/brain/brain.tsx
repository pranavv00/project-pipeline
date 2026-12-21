import "./brain.css";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { Section } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { Learning } from "./learning";
import { Notes } from "./notes";

type Query = Record<string, string | undefined>;

/** Brain: what measuring taught each brand, and the notes every agent reads before it decides. */
export async function BrainScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  return (
    <div className="screen brain">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Brain"
        path="/brain"
        brands={all}
        selected={selected?.slug}
        title="What we learned"
      >
        From measuring your own posts. Agents read this, and the notes below, before they decide.
      </ScreenHeader>
      <Learning brands={brands} db={rt.db} mode={rt.mode} now={now} />
      <Section title="Notes the agents read">
        <Notes
          db={rt.db}
          brand={selected?.slug}
          names={new Map(all.map((b) => [b.slug, b.name]))}
          q={query.q}
          note={query.note}
          view={query.view}
        />
      </Section>
    </div>
  );
}
