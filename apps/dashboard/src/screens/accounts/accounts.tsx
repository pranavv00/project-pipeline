import { readChannels } from "@studio/db";
import { brands as readBrands } from "../../reads";
import { oauthMessage } from "../../oauth";
import { runtime } from "../../runtime";
import { Banner, Section } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { Allowance, BrandAccounts, GoingLive, connection, type Group } from "../channels/channels";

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
      {message && (
        <Banner tone={query.result === "connected" ? "done" : "attention"}>{message}</Banner>
      )}
      <ScreenHeader
        name="Accounts"
        path="/accounts"
        brands={all}
        selected={selected?.slug}
        title={`${connected} of ${channels.length} channels connected`}
      >
        {dry
          ? "This is a dry run: every account is simulated and nothing uploads."
          : "Connecting opens the platform’s own sign-in page."}
      </ScreenHeader>
      <BrandAccounts groups={groups} now={now} mode={mode} />
      {channels.some((c) => c.account) && (
        <Section title="Platform limits, last 24 hours">
          <Allowance groups={groups} />
        </Section>
      )}
      {dry && <GoingLive />}
    </div>
  );
}
