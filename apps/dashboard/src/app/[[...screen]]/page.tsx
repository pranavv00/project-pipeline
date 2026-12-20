import { notFound } from "next/navigation";
import { listBrands, publishingPaused, readBoard, readChannels, readSignals } from "@studio/db";
import { runtime } from "../../runtime";
import { switchPublishing } from "../../actions";
import { oauthMessage } from "../../oauth";
import { Learning } from "../../learning";
// Imported by path so the Next bundle does not pull in the Temporal worker.
import { operatorActions } from "../../../../../packages/workflows/src/publishing/operator";
import { Channels, Slots } from "../../channels";
import { Board } from "../../board";
import { Brain } from "../../brain";
import { Styles, Autopilot } from "../../library";
import { age, stamp } from "../../format";
export const dynamic = "force-dynamic";
const screens = ["Today", "Autopilot", "Brain", "Styles", "Controller", "Accounts"];
type Query = Record<string, string | undefined>;

// https://nextjs.org/docs/app/getting-started/installation
/** Request-time snapshot shared by the header and the selected operational view. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ screen?: string[] }>;
  searchParams: Promise<Query>;
}) {
  const path = (await params).screen?.join("/") ?? "today";
  const title = screens.find((s) => s.toLowerCase() === path);
  if (!title) notFound();
  const q = await searchParams;
  const rt = await runtime(),
    { db, mode } = rt,
    now = rt.clock.now();
  const all = await listBrands(db);
  const selected = all.find((b) => b.slug === q.brand);
  const brands = selected ? [selected] : all;
  const paused = await publishingPaused(db);
  const today = title === "Today",
    controller = title === "Controller",
    accounts = title === "Accounts";
  const groups =
    today || controller || accounts
      ? await Promise.all(
          brands.map(async (brand) => ({
            brand,
            channels: await readChannels(db, brand, mode, now),
          })),
        )
      : [];
  const signals = today || controller ? await readSignals(db, mode) : null;
  const board = today || controller ? await readBoard(db, mode, now) : [];
  const cards = await Promise.all(
    board.flatMap((c) => {
      const brand = brands.find((b) => b.id === c.brand_id);
      if (!brand || (controller && c.state !== "needs_human")) return [];
      return [
        (async () => {
          // The same helper the CLI uses decides which buttons exist.
          const actions =
            c.state === "needs_human"
              ? await operatorActions(db, c.id).catch(() => ({ approve: null, targets: [] }))
              : { approve: null, targets: [] };
          return {
            ...c,
            targets: actions.targets,
            approve: actions.approve,
            name: brand.name,
            zone: brand.profile.timezone,
          };
        })(),
      ];
    }),
  );
  const zone = selected?.profile.timezone ?? "Asia/Kolkata";
  const brandQuery = selected ? "?brand=" + selected.slug : "";
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header>
        <strong>Studio</strong>
        <nav>
          {screens.map((s) => (
            <a
              key={s}
              href={"/" + s.toLowerCase() + brandQuery}
              aria-current={title === s ? "page" : undefined}
            >
              {s}
            </a>
          ))}
        </nav>
        <div className="row">
          <b className={"badge " + mode}>{mode === "live" ? "LIVE" : "DRY RUN"}</b>
          <form action={switchPublishing}>
            <button className="kill" name="intent" value={paused ? "resume" : "pause"}>
              {paused ? "Resume publishing" : "Pause all publishing"}
            </button>
          </form>
        </div>
      </header>
      {paused && <div className="banner">Publishing paused for all brands</div>}
      <main id="main" tabIndex={-1}>
        <div className="row heading">
          <h1>
            {today
              ? new Intl.DateTimeFormat("en-GB", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  timeZone: zone,
                }).format(now)
              : title}
          </h1>
          <form action={"/" + path}>
            <select aria-label="Brand" name="brand" defaultValue={selected?.slug ?? ""}>
              <option value="">All brands</option>
              {all.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>{" "}
            <button>Apply</button>
          </form>
          <small>
            As of {stamp(now, zone)} · {zone} <a href={"/" + path + brandQuery}>Refresh</a>
          </small>
        </div>
        {!all.length && <p>No brands configured.</p>}
        {today && (
          <Board initial={cards} now={now}>
            <Slots groups={groups} now={now} paused={paused} />
          </Board>
        )}
        {title === "Autopilot" && (
          <>
            <small>Source configuration · {rt.sources}</small>
            <Autopilot brands={brands} now={now} db={db} />
          </>
        )}
        {title === "Styles" && <Styles brands={brands} now={now} db={db} />}
        {title === "Brain" && (
          <>
            <Learning brands={brands} db={db} mode={mode} now={now} />
            <h2>Notes</h2>
            <Brain db={db} brand={selected?.slug} q={q.q} note={q.note} view={q.view} />
          </>
        )}
        {controller && (
          <>
            <h2>Channels</h2>
            <p className={!signals?.heartbeat || +now - +signals.heartbeat > 900000 ? "warn" : ""}>
              Publisher heartbeat ·{" "}
              {signals?.heartbeat
                ? age(signals.heartbeat, now)
                : "No heartbeat recorded. The publisher has not ticked in this mode yet."}
            </p>
            <Channels groups={groups} now={now} mode={mode} />
            <Board initial={cards} now={now} queue />
          </>
        )}
        {accounts && (
          <>
            {q.result && (
              <p role="status" className={q.result === "connected" ? "ok" : "warn"}>
                {oauthMessage(q.result, q.platform, q.other)}
              </p>
            )}
            <Channels groups={groups} now={now} mode={mode} accounts />
          </>
        )}
        {signals && !!signals.alerts.length && (
          <aside>
            <h2>Open alerts · all brands</h2>
            {signals.alerts.map((a) => (
              <p className="warn" key={a.id}>
                {a.name} {a.platform} · {a.message}
              </p>
            ))}
          </aside>
        )}
      </main>
    </>
  );
}
