import "./controller.css";
import Link from "next/link";
import { readChannels, readShell, readSignals } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { age } from "../../ui/format";
import { PageHeader, Section, Status } from "../../ui/parts";
import { Snapshot, UpdatedAgo } from "../../ui/shell-client";
import { freshnessTone } from "../../ui/tone";
import { AutonomyTable, Channels, connection, type Group } from "../channels/channels";

type Query = Record<string, string | undefined>;

/**
 * Controller: is publishing healthy, and how much runs without you. Decisions live on Today, so
 * this screen only counts them and links there.
 */
export async function ControllerScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db, mode } = rt;
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const [groups, signals, shell] = await Promise.all([
    Promise.all(
      brands.map(async (brand): Promise<Group> => ({
        brand,
        channels: await readChannels(db, brand, mode, now),
      })),
    ),
    readSignals(db, mode),
    readShell(db, mode),
  ]);
  const channels = groups.flatMap((g) => g.channels);
  const healthy = channels.filter((c) => connection(c, mode === "dry_run").tone === "done").length;
  const beat = signals.heartbeat ? +now - +signals.heartbeat : null;
  const beatTone = freshnessTone(beat, 30 * 60_000);
  const alerts = signals.alerts.filter((a) => !selected || a.name === selected.name);

  return (
    <div className="screen controller">
      <Snapshot at={now.toISOString()} />
      <PageHeader
        title="Controller"
        summary={
          <>
            <b>
              <span className="figure">{healthy}</span> of{" "}
              <span className="figure">{channels.length}</span>
            </b>{" "}
            channels healthy.{" "}
            {shell.waiting > 0 ? (
              <Link className="link" href="/today">
                <span className="figure">{shell.waiting}</span>{" "}
                {shell.waiting === 1 ? "thing waits" : "things wait"} for you on Today
              </Link>
            ) : (
              "Nothing waits for you."
            )}
          </>
        }
        meta={<UpdatedAgo />}
      />
      <BrandTabs path="/controller" brands={all} selected={selected?.slug} />
      <ul className="signals" role="list" aria-label="Publishing signals">
        <li>
          <Status tone={beatTone}>
            {signals.heartbeat
              ? "The publisher last checked for posts " + age(signals.heartbeat, now)
              : "The publisher has not started in this mode."}
          </Status>
          {beatTone !== "done" && beatTone !== "neutral" && (
            <small>
              It checks every few minutes while the worker runs. Booked posts wait until it does.
            </small>
          )}
        </li>
        {alerts.map((a) => (
          <li key={a.id}>
            <Status tone="attention">
              {a.name}
              {a.platform && " · " + a.platform}: {a.message}
            </Status>
          </li>
        ))}
      </ul>
      <Section title={<h2>Channels</h2>}>
        <Channels groups={groups} now={now} mode={mode} />
      </Section>
      <Section title={<h2>Autonomy</h2>}>
        <AutonomyTable brands={brands} />
      </Section>
    </div>
  );
}
