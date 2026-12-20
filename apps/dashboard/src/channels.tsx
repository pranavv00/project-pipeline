import { AutonomyMode, type Platform, type PublishMode } from "@studio/core";
import type { Brand, readChannels } from "@studio/db";
import { autonomy, connectFake, pause } from "./actions";
import { oauthReadiness } from "./oauth";
import { age, stamp, words } from "./format";
export type Group = { brand: Brand; channels: Awaited<ReturnType<typeof readChannels>> };

/** Display all configured times even before the first booking exists. */
export function Slots({ groups, now, paused }: { groups: Group[]; now: Date; paused: boolean }) {
  return (
    <div className="strip">
      {groups.map(({ brand, channels }) => (
        <div className="row" key={brand.id}>
          <strong>{brand.name}</strong>
          <small>{brand.profile.timezone}</small>
          {channels.map((c) => (
            <div key={c.platform}>
              {c.platform} {c.slots.length === 0 && "· No slot"}
              {c.slots.map((s) => {
                const status =
                  s.status ??
                  (s.at < now
                    ? "Unfilled"
                    : paused || brand.paused
                      ? "Paused"
                      : c.account?.status === "active"
                        ? "Open"
                        : (c.account?.status ?? "Disconnected"));
                const text = s.time + " · " + status;
                return s.video_id ? (
                  <a className="chip" key={s.time} href={"#" + s.video_id}>
                    {text}
                  </a>
                ) : (
                  <span className="chip" key={s.time}>
                    {text}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
/** In live mode: the OAuth button, or exactly which settings are missing instead of it. */
function Connect(props: { brand: string; platform: Platform; again: boolean }) {
  const readiness = oauthReadiness(props.platform, process.env, "live");
  if (!readiness.ready)
    return (
      <p className="warn">
        Cannot connect yet. Set in .env and restart: {readiness.missing.join(", ")}
      </p>
    );
  return (
    <form method="post" action="/oauth/start">
      <input type="hidden" name="brand" value={props.brand} />
      <input type="hidden" name="platform" value={props.platform} />
      <button className="primary">
        {props.again ? "Reconnect via " : "Connect via "}
        {props.platform === "youtube" ? "Google" : "Instagram"}
      </button>
      <small>Consent link valid for ten minutes, in this browser only</small>
    </form>
  );
}

/** In dry run: what a real connection would still need, so going live holds no surprise. */
function LiveNeeds({ platform }: { platform: Platform }) {
  const readiness = oauthReadiness(platform, process.env, "dry_run");
  return (
    <details>
      <summary>To connect a real account</summary>
      {readiness.ready
        ? "Ready"
        : "Needs " +
          readiness.missing.join(", ") +
          ". Real connections are made only in live mode."}
    </details>
  );
}

function Meter({ name, value, max }: { name: string; value: number; max: number }) {
  return (
    <label>
      {name} {value} / {max}
      <progress max={max || 1} value={value} />
    </label>
  );
}

/** Channel health and account controls share the same mode-scoped readings. */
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
    <>
      {accounts && (
        <p>
          {dry
            ? "Dry run connects fake accounts only. No OAuth, real token or upload. Real accounts connect here once PUBLISH_MODE=live."
            : "Connect a channel through the provider’s OAuth consent screen."}
        </p>
      )}
      {groups.map(({ brand: b, channels }) => (
        <section className="panel" key={b.id}>
          <div className="row">
            <h2>
              {b.name} {b.paused && "· Brand paused"}
            </h2>
            <small>{b.profile.timezone}</small>
            {!accounts && (
              <form action={autonomy}>
                <input type="hidden" name="brand" value={b.id} />
                <label>
                  Autonomy{" "}
                  <select key={b.autonomyMode} name="mode" defaultValue={b.autonomyMode}>
                    {AutonomyMode.options.map((m) => (
                      <option key={m} value={m}>
                        {words(m)}
                      </option>
                    ))}
                  </select>
                </label>{" "}
                <button>Save</button>
              </form>
            )}
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Connection</th>
                  <th>Last check</th>
                  {accounts ? (
                    <th>Token age</th>
                  ) : (
                    <>
                      <th>Last confirmed</th>
                      <th>Today / target</th>
                      <th>Next slot</th>
                    </>
                  )}
                  <th>Quota used</th>
                  {accounts && <th>Connect</th>}
                </tr>
              </thead>
              <tbody>
                {channels.map((c) => {
                  const a = c.account,
                    check = a?.last_health_check_at;
                  const disabled = dry && c.otherMode;
                  return (
                    <tr key={c.platform}>
                      <th>
                        {c.platform}
                        <small>{a?.external_id}</small>
                      </th>
                      <td>
                        <strong className={a?.status === "active" ? "ok" : "warn"}>
                          {a?.status === "active"
                            ? dry
                              ? "Fake connected"
                              : "Connected"
                            : words(a?.status ?? "Disconnected")}
                        </strong>
                        <small>
                          {a?.status_reason || (c.otherMode ? "Account in another mode" : "")}
                        </small>
                        {!accounts && a?.status !== "active" && (
                          <a href={"/accounts?brand=" + b.slug}>Open Accounts</a>
                        )}
                      </td>
                      <td>
                        {stamp(check, b.profile.timezone)}
                        <small className={!check || +now - +check > 21600000 ? "warn" : ""}>
                          {age(check, now)}
                        </small>
                      </td>
                      {accounts ? (
                        <td>
                          {dry
                            ? "No token"
                            : a?.token_obtained_at
                              ? age(a.token_obtained_at, now)
                              : "—"}
                          {a?.token_expires_at && (
                            <small>Expires {stamp(a.token_expires_at, b.profile.timezone)}</small>
                          )}
                        </td>
                      ) : (
                        <>
                          <td>{stamp(c.last, b.profile.timezone)}</td>
                          <td>
                            {c.total} / {c.slots.length}
                          </td>
                          <td>
                            {stamp(c.next?.at, b.profile.timezone)}
                            <small>{c.next?.status ?? (c.next ? "Unbooked" : "")}</small>
                          </td>
                        </>
                      )}
                      <td>
                        {c.platform === "youtube" ? (
                          <>
                            <Meter
                              name="Project uploads"
                              value={c.used.uploads}
                              max={a?.cap ?? 100}
                            />
                            <Meter name="Units" value={c.used.units} max={10000} />
                          </>
                        ) : (
                          <Meter name="Posts · 24h" value={c.used.units} max={a?.cap ?? 50} />
                        )}
                      </td>
                      {accounts && (
                        <td>
                          {a?.status === "active" ? (
                            <form action={pause}>
                              <input type="hidden" name="id" value={a.id} />
                              <button aria-label={`Pause ${b.name} ${c.platform}`}>Pause</button>
                            </form>
                          ) : disabled ? (
                            "Live account protected"
                          ) : dry ? (
                            <form action={connectFake}>
                              <input type="hidden" name="brand" value={b.id} />
                              <input type="hidden" name="platform" value={c.platform} />
                              <button>{a ? "Resume fake" : "Connect fake"}</button>
                            </form>
                          ) : (
                            <Connect brand={b.id} platform={c.platform} again={!!a} />
                          )}
                          {dry && <LiveNeeds platform={c.platform} />}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {!accounts && (
        <details>
          <summary>How autonomy affects approval</summary>Approve all requires topic and final
          approval. Approve flagged asks for videos with a score below four on any attempt.
          Automatic skips routine approvals. Sensitive topics and review holds still need you.
        </details>
      )}
    </>
  );
}
