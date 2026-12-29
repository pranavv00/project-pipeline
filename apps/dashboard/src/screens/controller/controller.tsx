import "./controller.css";
import { readChannels, readSignals } from "@studio/db";
import { brands as readBrands, paused as readPaused } from "../../reads";
import { runtime } from "../../runtime";
import { age } from "../../ui/format";
import { platformName } from "../../ui/icons";
import { Section, Status } from "../../ui/parts";
import { failure } from "../../ui/failure";
import { Technical } from "../../ui/reason";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { WORKER_SILENT_MS, freshnessTone } from "../../ui/tone";
import { BrandControls, BrokenChannels, connection, type Group } from "../channels/channels";

type Query = Record<string, string | undefined>;

/**
 * Controller: is publishing healthy, and how much runs without you. A channel that stopped comes
 * first with the way to fix it; then one row per brand holds its next posts and its approval
 * policy. Decisions live on Today.
 */
export async function ControllerScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db, mode } = rt;
  const dry = mode === "dry_run";
  const now = rt.clock.now();
  const [all, paused] = await Promise.all([readBrands(), readPaused()]);
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const [groups, signals] = await Promise.all([
    Promise.all(
      brands.map(async (brand): Promise<Group> => ({
        brand,
        channels: await readChannels(db, brand, mode, now),
      })),
    ),
    readSignals(db, mode),
  ]);
  const broken = groups.flatMap((g) =>
    g.channels.filter((c) => connection(c, dry).broken).map((c) => g.brand.name + c.platform),
  );
  const beat = signals.heartbeat ? +now - +signals.heartbeat : null;
  const stopped = freshnessTone(beat, WORKER_SILENT_MS) === "danger";
  // A broken channel raises its own alert; it already leads the screen, so it is not said twice.
  const alerts = signals.alerts.filter(
    (a) => (!selected || a.name === selected.name) && !broken.includes(a.name + (a.platform ?? "")),
  );

  return (
    <div className="screen controller">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Controller"
        path="/controller"
        brands={all}
        selected={selected?.slug}
        title={
          broken.length ? (
            <>
              <span className="hot">{broken.length}</span>{" "}
              {broken.length === 1 ? "channel needs you" : "channels need you"}
            </>
          ) : paused ? (
            "Publishing is paused"
          ) : stopped ? (
            "The publisher has stopped"
          ) : beat === null ? (
            "The publisher has not started"
          ) : (
            "Publishing is running"
          )
        }
      >
        {signals.heartbeat
          ? "The publisher last looked for posts to send " + age(signals.heartbeat, now) + "."
          : "Booked posts wait until the worker starts."}
        {stopped && " It normally looks every few minutes. Booked posts wait until it is back."}
      </ScreenHeader>
      <BrokenChannels groups={groups} dry={dry} />
      {alerts.length > 0 && (
        <ul className="alerts" role="list" aria-label="Alerts">
          {alerts.map((a) => (
            <li key={a.id}>
              <Status tone="attention">
                {[a.name, a.platform && platformName(a.platform)].filter(Boolean).join(", ")}
                {a.name || a.platform ? ": " : ""}
                {failure(a.message).said}
              </Status>
              <Technical text={a.message} />
            </li>
          ))}
        </ul>
      )}
      <Section title="How much runs without you">
        <BrandControls groups={groups} now={now} dry={dry} />
      </Section>
    </div>
  );
}
