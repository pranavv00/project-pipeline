import "./channels.css";
import { AutonomyMode, type Platform, type PublishMode } from "@studio/core";
import type { Brand, readChannels } from "@studio/db";
import { autonomy, connectFake, pause } from "../../actions";
import { oauthReadiness } from "../../oauth";
import { age, label, stamp } from "../../ui/format";
import { Platform as PlatformMark, platformName } from "../../ui/icons";
import { Meter, Status } from "../../ui/parts";
import type { Tone } from "../../ui/tone";

export type Group = { brand: Brand; channels: Awaited<ReturnType<typeof readChannels>> };
type Channel = Group["channels"][number];

const AUTONOMY: Record<AutonomyMode, [string, string]> = {
  approve_all: ["Approve everything", "You sign off every topic and every finished video."],
  approve_flagged: [
    "Approve flagged",
    "You see only videos that scored under four on any attempt.",
  ],
  automatic: [
    "Automatic",
    "Routine approvals are skipped. Sensitive topics and review holds still come to you.",
  ],
};

/** A channel's connection in a dot and a word. */
export function connection(c: Channel, dry: boolean): { tone: Tone; words: string; note?: string } {
  const a = c.account;
  if (!a)
    return c.otherMode
      ? { tone: "neutral", words: "Not connected", note: "A live account holds this slot" }
      : { tone: "neutral", words: "Not connected" };
  if (a.status === "active")
    return {
      tone: "done",
      words: dry ? "Connected (simulated)" : "Connected",
      note: a.status_reason ?? undefined,
    };
  if (a.status === "paused")
    return { tone: "pending", words: "Paused", note: a.status_reason ?? undefined };
  if (a.status === "auth_error")
    return { tone: "attention", words: "Needs reconnecting", note: a.status_reason ?? undefined };
  return { tone: "neutral", words: label(a.status), note: a.status_reason ?? undefined };
}

/** In live mode: the OAuth button, or exactly which settings are missing instead of it. */
function Connect(props: { brand: string; platform: Platform; again: boolean }) {
  const readiness = oauthReadiness(props.platform, process.env, "live");
  if (!readiness.ready)
    return (
      <p className="cell-note tone-pending tone-text">
        Needs these settings in the server&apos;s environment:{" "}
        <span className="figure">{readiness.missing.join(", ")}</span>
      </p>
    );
  return (
    <form method="post" action="/oauth/start" className="cell-form">
      <input type="hidden" name="brand" value={props.brand} />
      <input type="hidden" name="platform" value={props.platform} />
      <button className="btn btn-primary btn-sm">
        {props.again ? "Reconnect with " : "Connect with "}
        {props.platform === "youtube" ? "Google" : "Instagram"}
      </button>
      <small className="faint">The consent link works for ten minutes, in this browser only.</small>
    </form>
  );
}

function Quota({ c }: { c: Channel }) {
  const rows: [string, number, number][] =
    c.platform === "youtube"
      ? [
          ["uploads", c.used.uploads, c.account?.cap ?? 100],
          ["API units", c.used.units, 10000],
        ]
      : [["posts in 24 h", c.used.units, c.account?.cap ?? 50]];
  // A meter only once a limit is getting close; until then a plain count says enough.
  return (
    <div className="quota">
      {rows.map(([name, used, max]) =>
        used / max >= 0.7 ? (
          <Meter key={name} label={label(name)} value={used} max={max} />
        ) : (
          <span key={name} className="quota-line">
            <span className="figure">{used.toLocaleString("en-IN")}</span> of{" "}
            <span className="figure">{max.toLocaleString("en-IN")}</span> {name}
          </span>
        ),
      )}
    </div>
  );
}

/**
 * Every channel of every brand in one table, in the server's publish mode. Controller shows
 * delivery (last confirmed, posts today against slots, next slot); Accounts shows the connection
 * and its controls.
 */
export function Channels({
  groups,
  now,
  mode,
  accounts = false,
}: {
  groups: Group[];
  now: Date;
  mode: PublishMode;
  accounts?: boolean;
}) {
  const dry = mode === "dry_run";
  return (
    <div className="table-wrap">
      <table className="table channels">
        <thead>
          <tr>
            <th>Brand</th>
            <th>Channel</th>
            <th>Connection</th>
            {accounts ? (
              <>
                <th className="wide-only">Last check</th>
                {!dry && <th className="wide-only">Sign-in</th>}
                <th className="wide-only">Use today</th>
                <th className="action-col">
                  <span className="sr-only">Action</span>
                </th>
              </>
            ) : (
              <>
                <th className="wide-only">Last post</th>
                <th className="num wide-only">Posted today</th>
                <th>Next slot</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {groups.flatMap(({ brand: b, channels }) =>
            channels.map((c, i) => {
              const a = c.account;
              const zone = b.profile.timezone;
              const check = a?.last_health_check_at;
              const conn = connection(c, dry);
              const stale = !check || +now - +check > 6 * 3600_000;
              return (
                <tr
                  key={b.id + c.platform}
                  className={i === channels.length - 1 ? "group-end" : undefined}
                >
                  <th scope="row" className="channels-brand">
                    {i === 0 && (
                      <>
                        {b.name}
                        {b.paused && <small>Paused</small>}
                      </>
                    )}
                  </th>
                  <td>
                    <span className="channel-name">
                      <PlatformMark platform={c.platform} label={false} />
                      {platformName(c.platform)}
                    </span>
                    {a?.external_id && <small className="figure">{a.external_id}</small>}
                  </td>
                  <td>
                    <Status tone={conn.tone}>{conn.words}</Status>
                    {conn.note && <small>{conn.note}</small>}
                    {!accounts && a?.status !== "active" && (
                      <a className="link cell-link" href={"/accounts?brand=" + b.slug}>
                        Fix in Accounts
                      </a>
                    )}
                  </td>
                  {accounts ? (
                    <>
                      <td className="wide-only">
                        <span className={stale ? "tone-pending tone-text" : undefined}>
                          {age(check, now)}
                        </span>
                      </td>
                      {!dry && (
                        <td className="wide-only">
                          {a?.token_obtained_at
                            ? "Signed in " + age(a.token_obtained_at, now)
                            : "—"}
                          {a?.token_expires_at && (
                            <small>Expires {stamp(a.token_expires_at, zone)}</small>
                          )}
                        </td>
                      )}
                      <td className="wide-only">
                        <Quota c={c} />
                      </td>
                      <td className="action-col">
                        <AccountAction brand={b} channel={c} dry={dry} />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="figure wide-only">{c.last ? age(c.last, now) : "None yet"}</td>
                      <td className="num wide-only">
                        {c.total} of {c.slots.length}
                      </td>
                      <td>
                        <span className="figure">{stamp(c.next?.at, zone)}</span>
                        <small>
                          {c.next
                            ? c.next.status
                              ? label(c.next.status)
                              : "Open"
                            : "No slot this week"}
                        </small>
                      </td>
                    </>
                  )}
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Pause, connect or reconnect one channel's account. */
function AccountAction({
  brand: b,
  channel: c,
  dry,
}: {
  brand: Brand;
  channel: Channel;
  dry: boolean;
}) {
  const a = c.account;
  if (a?.status === "active")
    return (
      <form action={pause}>
        <input type="hidden" name="id" value={a.id} />
        <button className="btn btn-sm" aria-label={`Pause ${b.name} ${platformName(c.platform)}`}>
          Pause
        </button>
      </form>
    );
  if (dry && c.otherMode) return <span className="faint">A live account holds this slot</span>;
  if (dry)
    return (
      <form action={connectFake}>
        <input type="hidden" name="brand" value={b.id} />
        <input type="hidden" name="platform" value={c.platform} />
        <button className="btn btn-primary btn-sm">{a ? "Resume" : "Connect"}</button>
      </form>
    );
  return <Connect brand={b.id} platform={c.platform} again={!!a} />;
}

/** In dry run: what connecting real accounts will need, said once for the page. */
export function GoingLive() {
  const rows = (["youtube", "instagram"] as const).map((p) => ({
    p,
    r: oauthReadiness(p, process.env, "dry_run"),
  }));
  return (
    <details className="disclosure">
      <summary>What connecting real accounts will need</summary>
      <ul className="going-live" role="list">
        {rows.map(({ p, r }) => (
          <li key={p}>
            <b>{platformName(p)}</b>{" "}
            {r.ready ? (
              "is ready. Real accounts connect only when Studio publishes for real."
            ) : (
              <>
                needs these settings in the server&apos;s environment:{" "}
                <span className="figure">{r.missing.join(", ")}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Each brand's approval policy, one row per brand. */
export function AutonomyTable({ brands }: { brands: Brand[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Brand</th>
            <th>What reaches you</th>
          </tr>
        </thead>
        <tbody>
          {brands.map((b) => (
            <tr key={b.id}>
              <th scope="row">{b.name}</th>
              <td>
                <Autonomy brand={b} />
                <small>{AUTONOMY[b.autonomyMode][1]}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The brand's approval policy as three buttons; one click saves. Works without JavaScript. */
function Autonomy({ brand }: { brand: Brand }) {
  return (
    <form action={autonomy} className="autonomy" aria-label={"Autonomy for " + brand.name}>
      <input type="hidden" name="brand" value={brand.id} />
      <span className="segmented" role="group">
        {AutonomyMode.options.map((m) => (
          <button
            key={m}
            name="mode"
            value={m}
            className="segment"
            aria-pressed={brand.autonomyMode === m}
            title={AUTONOMY[m][1]}
          >
            {AUTONOMY[m][0]}
          </button>
        ))}
      </span>
    </form>
  );
}

export { AUTONOMY };
