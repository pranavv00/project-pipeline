import { readChannels } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { oauthMessage } from "../../oauth";
import { runtime } from "../../runtime";
import { BrandTabs } from "../../ui/brand-tabs";
import { Banner, PageHeader } from "../../ui/parts";
import { Snapshot, UpdatedAgo } from "../../ui/shell-client";
import { Channels, GoingLive, connection, type Group } from "../channels/channels";

type Query = Record<string, string | undefined>;

/** Accounts: connect, pause and check the account behind each brand's channels. */
export async function AccountsScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db, mode } = rt;
  const now = rt.clock.now();
  const all = await readBrands();
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const groups = await Promise.all(
    brands.map(async (brand): Promise<Group> => ({
      brand,
      channels: await readChannels(db, brand, mode, now),
    })),
  );
  const dry = mode === "dry_run";
  const channels = groups.flatMap((g) => g.channels);
  const connected = channels.filter((c) => connection(c, dry).tone === "done").length;
  const message = query.result
    ? oauthMessage(query.result, query.platform, query.other)
    : undefined;
  return (
    <div className="screen accounts">
      <Snapshot at={now.toISOString()} />
      <PageHeader
        title="Accounts"
        summary={
          <>
            <b>
              <span className="figure">{connected}</span> of{" "}
              <span className="figure">{channels.length}</span>
            </b>{" "}
            channels connected.{" "}
            {dry
              ? "In dry run every account is simulated: nothing uploads and no real sign-in is kept."
              : "Connect a channel through the platform’s own sign-in page."}
          </>
        }
        meta={<UpdatedAgo />}
      />
      {message && (
        <Banner tone={query.result === "connected" ? "done" : "attention"}>
          <span role="status">{message}</span>
        </Banner>
      )}
      <BrandTabs path="/accounts" brands={all} selected={selected?.slug} />
      <Channels groups={groups} now={now} mode={mode} accounts />
      {dry && <GoingLive />}
    </div>
  );
}
