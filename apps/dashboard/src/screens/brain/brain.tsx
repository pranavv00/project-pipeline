import "./brain.css";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { PageHeader, Section } from "../../ui/parts";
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
      <PageHeader
        title="Brain"
        summary={
          <>What measuring taught each brand, and the notes every agent reads before it decides.</>
        }
      />
      <BrandTabs path="/brain" brands={all} selected={selected?.slug} />
      <Section title={<h2>What we learned</h2>}>
        <div className="learning-stack">
          <Learning brands={brands} db={rt.db} mode={rt.mode} now={now} />
        </div>
      </Section>
      <Section title={<h2>Notes</h2>}>
        <Notes db={rt.db} brand={selected?.slug} q={query.q} note={query.note} view={query.view} />
      </Section>
    </div>
  );
}
