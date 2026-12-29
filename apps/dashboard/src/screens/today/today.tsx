import "./today.css";
import { readBoard, readTodaySlots, readVideoDetail } from "@studio/db";
import { brands as readBrands, paused as readPaused } from "../../reads";
// Imported by path so the Next bundle does not pull in the Temporal worker.
import { operatorActions } from "@studio/workflows/operator";
import { runtime } from "../../runtime";
import { Snapshot } from "../../ui/shell-client";
import { TodayBoard } from "./board";
import { laneOf, type Card } from "./model";
import type { SlotGroup } from "./slots";

export type Query = Record<string, string | undefined>;

/**
 * Today, on the server: the board for every brand (or one, from ?brand=), each held card's
 * permitted actions from the same helper the CLI uses, today's slots, and the open card's detail
 * when ?open= names one. Everything interactive happens in TodayBoard.
 */
export async function TodayScreen({ query }: { query: Query }) {
  const rt = await runtime();
  const { db, mode } = rt;
  const now = rt.clock.now();
  const [all, paused, board] = await Promise.all([
    readBrands(),
    readPaused(),
    readBoard(db, mode, now),
  ]);
  const selected = all.find((b) => b.slug === query.brand);
  const brands = selected ? [selected] : all;
  const byId = new Map(all.map((b) => [b.id, b]));

  const [cards, slots, detail] = await Promise.all([
    Promise.all(
      board.flatMap((c) => {
        const brand = byId.get(c.brand_id);
        if (!brand) return [];
        // The same helper the CLI uses decides which buttons exist.
        const actions =
          c.state === "needs_human"
            ? operatorActions(db, c.id).catch(() => ({ approve: null, targets: [] }))
            : Promise.resolve({ approve: null, targets: [] });
        return actions.then((a): Card => ({
          ...c,
          targets: a.targets,
          approve: a.approve,
          name: brand.name,
          slug: brand.slug,
          zone: brand.profile.timezone,
        }));
      }),
    ),
    readTodaySlots(db, brands, mode, now),
    query.open ? readVideoDetail(db, query.open, mode).catch(() => undefined) : undefined,
  ]);
  const waiting = new Map<string, number>();
  for (const c of cards)
    if (laneOf(c) === "needs") waiting.set(c.slug, (waiting.get(c.slug) ?? 0) + 1);

  const groups: SlotGroup[] = brands.map((brand) => ({
    slug: brand.slug,
    name: brand.name,
    paused: paused || brand.paused,
    slots: (["youtube", "instagram"] as const).flatMap((platform) =>
      slots
        .filter((s) => s.brand_id === brand.id && s.platform === platform)
        .map((s) => ({
          platform: s.platform,
          time: s.time,
          at: s.at.toISOString(),
          status: s.status,
          videoId: s.video_id,
          account: s.account,
        })),
    ),
  }));
  const zone = selected?.profile.timezone ?? all[0]?.profile.timezone ?? "Asia/Kolkata";
  const heading = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: zone,
  }).format(now);

  return (
    <>
      <Snapshot at={now.toISOString()} />
      <TodayBoard
        initial={selected ? cards.filter((c) => c.brand_id === selected.id) : cards}
        now={now.toISOString()}
        heading={heading}
        brands={all.map((b) => ({ slug: b.slug, name: b.name, waiting: waiting.get(b.slug) ?? 0 }))}
        selected={selected?.slug}
        groups={groups}
        openId={query.open}
        detail={detail ?? null}
        shared={!!process.env.DATABASE_URL?.trim()}
      />
    </>
  );
}
