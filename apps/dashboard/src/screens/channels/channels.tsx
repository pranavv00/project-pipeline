import "./channels.css";
import { AutonomyMode, type Platform, type PublishMode } from "@studio/core";
import type { Brand, readChannels } from "@studio/db";
import { autonomy, connectFake, pause } from "../../actions";
import { oauthReadiness } from "../../oauth";
import { age, label, stamp } from "../../ui/format";
import { Platform as PlatformMark, platformName } from "../../ui/icons";
import { failure } from "../../ui/failure";
import { Meter, Status } from "../../ui/parts";
import { SettingForm } from "../../ui/setting-form";
import type { Tone } from "../../ui/tone";
import { slotLabel } from "../today/model";

export type Group = { brand: Brand; channels: Awaited<ReturnType<typeof readChannels>> };
type Channel = Group["channels"][number];

/** How much runs without the operator: the button, and what it means. */
const AUTONOMY: Record<AutonomyMode, [string, string]> = {
  approve_all: ["Ask every time", "You sign off every topic and every finished video."],
  approve_flagged: [
    "Ask when unsure",
    "You see a video only if a check scored under 4 on any attempt.",
  ],
  automatic: [
    "Run by itself",
    "Nothing routine comes to you. Sensitive topics and failed reviews still do.",
  ],
};

const REASONS: Record<string, string> = {
  permissions: "It lost permission to post. Connect it again.",
  auth: "The platform refused its sign-in. Connect it again.",
  expired: "Its sign-in expired. Connect it again.",
  "Paused by operator": "You paused it.",
};

/**
 * A channel's connection in a dot and a few words, and whether it is broken: stopped by something
 * other than the operator's own pause, so only the operator can bring it back.
 */
export function connection(
  c: Channel,
  dry: boolean,
): { tone: Tone; words: string; note?: string; broken: boolean } {
  const a = c.account;
  if (!a)
    return {
      tone: "neutral",
      words: "Not connected",
      note: c.otherMode ? "A live account holds this place." : undefined,
      broken: false,
    };
  const note = a.status_reason
    ? (REASONS[a.status_reason] ?? failure(a.status_reason).said)
    : undefined;
  if (a.status === "active")
    return {
      tone: "done",
      words: dry ? "Connected (simulated)" : "Connected",
      note,
      broken: false,
    };
  const broken = a.status_reason !== "Paused by operator";
  const words = a.status === "auth_error" ? "Needs reconnecting" : label(a.status);
  return { tone: broken ? "attention" : "pending", words, note, broken };
}

/** Each channel that stopped by itself, with what happened and the way to fix it. */
export function BrokenChannels({ groups, dry }: { groups: Group[]; dry: boolean }) {
  const broken = groups.flatMap(({ brand, channels }) =>
    channels.flatMap((c) => {
      const state = connection(c, dry);
      return state.broken ? [{ brand, c, state }] : [];
    }),
  );
  if (!broken.length) return null;
  return (
    <ul className="broken" role="list">
      {broken.map(({ brand, c, state }) => (
        <li key={brand.id + c.platform}>
          <PlatformMark platform={c.platform} label={false} />
          <div>
            <h2>
              {brand.name} on {platformName(c.platform)} is {state.words.toLowerCase()}
            </h2>
            <p>{state.note ?? "Nothing posts there until it is back."}</p>
          </div>
          <a
            className="btn btn-primary btn-lg"
            href={"/accounts?brand=" + brand.slug}
            aria-label={`Fix ${brand.name} on ${platformName(c.platform)}`}
          >
            Fix it
          </a>
        </li>
      ))}
    </ul>
  );
}

/** One row per brand: what each channel has posted and posts next, and how much runs by itself. */
export function BrandControls({ groups, now, dry }: { groups: Group[]; now: Date; dry: boolean }) {
  return (
    <>
      <ul className="brand-rows" role="list">
        {groups.map(({ brand, channels }) => (
          <li key={brand.id}>
            <h3>
              {brand.name}
              {brand.paused && <small className="tone-pending tone-text">Paused</small>}
            </h3>
            <div className="brand-next">
              {channels.map((c) => {
                const state = connection(c, dry);
                return (
                  <p key={c.platform}>
                    <PlatformMark platform={c.platform} label={false} />
                    <span className="sr-only">{platformName(c.platform)}: </span>
                    {state.tone === "done" ? (
                      <span>
                        {c.next
                          ? "Next " + slotLabel(c.next.at, brand.profile.timezone, now)
                          : "No posting time this week"}
                        <small>
                          {c.total} of {c.slots.length} posted today
                        </small>
                      </span>
                    ) : (
                      <Status tone={state.tone}>
                        <a className="link" href={"/accounts?brand=" + brand.slug}>
                          {state.words}
                        </a>
                      </Status>
                    )}
                  </p>
                );
              })}
            </div>
            <Autonomy brand={brand} />
          </li>
        ))}
      </ul>
      <dl className="autonomy-key">
        {AutonomyMode.options.map((m) => (
          <div key={m}>
            <dt>{AUTONOMY[m][0]}</dt>
            <dd>{AUTONOMY[m][1]}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The brand's approval policy as three buttons; one click saves. */
function Autonomy({ brand }: { brand: Brand }) {
  return (
    <SettingForm
      action={autonomy}
      label={"What reaches you from " + brand.name}
      saved={Object.fromEntries(
        AutonomyMode.options.map((m) => [m, `${brand.name}: ${AUTONOMY[m][0].toLowerCase()}`]),
      )}
      undo={{ action: autonomy, fields: { brand: brand.id, mode: brand.autonomyMode } }}
    >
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
    </SettingForm>
  );
}

// A connection check older than this is worth saying out loud.
const STALE_CHECK_MS = 6 * 3600_000;

/** Every brand's two channels with the one thing to do for each: connect, pause or bring back. */
export function BrandAccounts({
  groups,
  now,
  mode,
}: {
  groups: Group[];
  now: Date;
  mode: PublishMode;
}) {
  const dry = mode === "dry_run";
  return (
    <ul className="brand-accounts" role="list">
      {groups.map(({ brand, channels }) => (
        <li key={brand.id}>
          <h2>
            {brand.name}
            {brand.paused && <small className="tone-pending tone-text">Paused</small>}
          </h2>
          {channels.map((c) => {
            const a = c.account;
            const state = connection(c, dry);
            const check = a?.last_health_check_at;
            return (
              <div className="channel" key={c.platform}>
                <PlatformMark platform={c.platform} label={false} />
                <div>
                  <b>{platformName(c.platform)}</b>
                  <Status tone={state.tone}>{state.words}</Status>
                  {state.note && <small>{state.note}</small>}
                  {!dry && a?.external_id && <small className="figure">{a.external_id}</small>}
                  {!dry && a?.token_expires_at && (
                    <small>
                      Sign-in lasts until {stamp(a.token_expires_at, brand.profile.timezone)}
                    </small>
                  )}
                  {a && (!check || +now - +check > STALE_CHECK_MS) && (
                    <small className="tone-pending tone-text">Last checked {age(check, now)}</small>
                  )}
                </div>
                <AccountAction brand={brand} channel={c} dry={dry} />
              </div>
            );
          })}
        </li>
      ))}
    </ul>
  );
}

/** Pause, connect or bring back one channel's account. */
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
  const verb = !a ? "Connect" : connection(c, dry).broken ? "Connect again" : "Resume";
  const where = b.name + " " + platformName(c.platform);
  if (a?.status === "active")
    return (
      <SettingForm
        action={pause}
        saved={where + " is paused. Nothing posts there until you resume it."}
        // A real account comes back only through its platform's own sign-in.
        undo={
          dry ? { action: connectFake, fields: { brand: b.id, platform: c.platform } } : undefined
        }
      >
        <input type="hidden" name="id" value={a.id} />
        <button className="btn btn-ghost btn-sm" aria-label={"Pause " + where}>
          Pause
        </button>
      </SettingForm>
    );
  if (dry && c.otherMode) return null;
  if (dry)
    return (
      <SettingForm action={connectFake} saved={where + " is connected."}>
        <input type="hidden" name="brand" value={b.id} />
        <input type="hidden" name="platform" value={c.platform} />
        <button className="btn btn-primary btn-sm" aria-label={verb + " " + where}>
          {verb}
        </button>
      </SettingForm>
    );
  return <Connect brand={b.id} platform={c.platform} again={!!a} />;
}

/** In live mode: the OAuth button, or exactly which settings are missing instead of it. */
function Connect(props: { brand: string; platform: Platform; again: boolean }) {
  const readiness = oauthReadiness(props.platform, process.env, "live");
  if (!readiness.ready)
    return (
      <p className="channel-note">
        Needs these settings in the server&apos;s environment:{" "}
        <span className="figure">{readiness.missing.join(", ")}</span>
      </p>
    );
  return (
    <form method="post" action="/oauth/start" className="channel-connect">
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

/**
 * What the platforms still allow today. YouTube counts every channel together, so it is said once;
 * Instagram counts each account, so the busiest one stands for the rest.
 */
export function Allowance({ groups }: { groups: Group[] }) {
  const all = groups.flatMap((g) => g.channels.map((c) => ({ c, brand: g.brand })));
  const youtube = all.find(({ c }) => c.platform === "youtube" && c.account)?.c;
  const instagram = all
    .filter(({ c }) => c.platform === "instagram" && c.account)
    .sort((a, b) => b.c.used.units - a.c.used.units)[0];
  if (!youtube && !instagram) return null;
  return (
    <div className="allowance">
      {youtube && (
        <>
          <Meter
            label="YouTube uploads"
            value={youtube.used.uploads}
            max={youtube.account?.cap ?? 100}
          />
          <Meter label="YouTube API units" value={youtube.used.units} max={10000} />
        </>
      )}
      {instagram && (
        <Meter
          label={
            groups.length > 1
              ? "Instagram posts, busiest account: " + instagram.brand.name
              : "Instagram posts"
          }
          value={instagram.c.used.units}
          max={instagram.c.account?.cap ?? 50}
        />
      )}
    </div>
  );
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
