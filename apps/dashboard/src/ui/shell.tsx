import type { ReactNode } from "react";
import Link from "next/link";
import { StudioMark } from "./icons";
import { Dot } from "./parts";
import {
  CommandProvider,
  KillSwitch,
  LiveNotice,
  LiveProvider,
  LiveStatus,
  MobileBar,
  RailNav,
  SearchButton,
} from "./shell-client";

export interface ShellProps {
  mode: "dry_run" | "live";
  paused: boolean;
  /** Things held for the operator, across all brands. */
  waiting: number;
  brands: { slug: string; name: string }[];
  heartbeat: string | null;
  serverNow: string;
  stamp: string;
  children: ReactNode;
}

/**
 * The app shell, rendered once by the console layout and kept mounted while screens change:
 * the rail (search, screens, kill switch, server and publisher status) and the main region.
 * Below 900 px the rail folds into a top bar with a drawer.
 */
export function Shell(props: ShellProps) {
  const { mode, paused, waiting } = props;
  const rail = (
    <div className="rail-inner">
      <div className="rail-top">
        <div className="row" style={{ ["--gap" as string]: "0" }}>
          <Link className="rail-logo" href="/today">
            <StudioMark width={17} height={17} />
            <span>Studio</span>
          </Link>
          <span
            className={"rail-mode " + mode}
            title={
              mode === "live"
                ? "PUBLISH_MODE=live: posting to real accounts"
                : "PUBLISH_MODE=dry_run: fake platforms, nothing posts"
            }
          >
            {mode === "live" ? "LIVE" : "DRY RUN"}
          </span>
        </div>
        <SearchButton />
      </div>
      <RailNav waiting={waiting} />
      <div className="rail-foot">
        <KillSwitch paused={paused} />
        {process.env.DASHBOARD_PASSPHRASE?.trim() ? (
          <form action="/session" method="post">
            <button className="sign-out" name="logout" value="1">
              Sign out
            </button>
          </form>
        ) : null}
        <LiveStatus heartbeat={props.heartbeat} />
      </div>
    </div>
  );
  return (
    <LiveProvider serverNow={props.serverNow} stamp={props.stamp}>
      <CommandProvider brands={props.brands} paused={paused}>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <div className="app">
          <aside className="rail" aria-label="Studio">
            {rail}
          </aside>
          <MobileBar mode={mode} waiting={waiting} rail={rail} />
          <main id="main" tabIndex={-1} className="main">
            {paused && (
              <div className="paused-banner" role="status">
                <Dot tone="danger" />
                <b>Publishing is paused for every brand.</b>
                <span>Work carries on; nothing uploads until you resume.</span>
              </div>
            )}
            <LiveNotice />
            {props.children}
          </main>
        </div>
      </CommandProvider>
    </LiveProvider>
  );
}
