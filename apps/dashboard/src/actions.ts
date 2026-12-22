"use server";
// https://nextjs.org/docs/app/getting-started/updating-data
// https://nextjs.org/docs/app/api-reference/functions/revalidatePath
import { revalidatePath } from "next/cache";
import { AccountId, ActiveState, AutonomyMode, BrandId, Platform, VideoId } from "@studio/core";
import {
  ensureAccount,
  getBrand,
  getAccount,
  getVideoPosition,
  IllegalTransitionError,
  latestPackageId,
  pauseAccount,
  queueTransaction,
  resumeDemoAccount,
  setBrandAutonomy,
  setPublishingPaused,
  setResultSlots,
} from "@studio/db";
// The operator entry point keeps the Temporal worker out of Next.
import { decideVideo } from "@studio/workflows/operator";
import { slots } from "@studio/publisher/scheduler";
import { publisher, runtime } from "./runtime";

export interface Decision {
  id: string;
  revision: number;
  packageId: string | null;
  /** "approve", "reject" or the active state to release the video to. */
  target: string;
  /** Why it is rejected, or what to change when it is sent back. */
  reason?: string;
}
export type DecisionResult = { ok: true } | { ok: false; message: string };

const STALE =
  "This card changed since you opened it. Refresh to read the current hold and package.";
// Messages from the shared operator helpers that are safe and useful to show as they are.
const explained = [
  "Release unavailable",
  "Approval refused.",
  "A reason is required",
  "Review changed",
  "Video is not in needs_human",
];

/**
 * Apply an operator decision through the same helper the CLI uses, after checking on the
 * server that the hold revision and package the operator was looking at are still current.
 */
export async function decide(input: Decision): Promise<DecisionResult> {
  try {
    const rt = await runtime("action");
    const id = VideoId.parse(input.id);
    const decision =
      input.target === "reject"
        ? { type: "reject" as const, reason: input.reason?.trim() ?? "" }
        : input.target === "approve"
          ? { type: "approve" as const }
          : {
              type: "release" as const,
              to: ActiveState.parse(input.target),
              note: input.reason?.trim().slice(0, 2000),
            };
    // queueTransaction hands decideVideo a handle whose transactions join this one, so the
    // stale check and the decision commit together.
    await queueTransaction(rt.db, async (tx) => {
      await tx.query("SELECT id FROM videos WHERE id=$1 FOR UPDATE", [id]);
      const current = await getVideoPosition(tx, id);
      const { rows } = await tx.query<{ revision: number | null }>(
        "SELECT max(id) AS revision FROM video_events WHERE video_id=$1",
        [id],
      );
      if (
        current.state !== "needs_human" ||
        Number(rows[0]?.revision) !== input.revision ||
        ((await latestPackageId(tx, id)) ?? null) !== input.packageId
      )
        throw new Error(STALE);
      await decideVideo(tx, id, decision, rt.clock.now());
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    return {
      ok: false,
      message:
        e instanceof IllegalTransitionError ||
        message === STALE ||
        explained.some((m) => message.startsWith(m))
          ? message
          : "Decision not confirmed. Refresh to check the current hold and package.",
    };
  }
}

export interface Reschedule {
  videoId: string;
  platform: string;
  /** The slot the operator was looking at, as an ISO string. */
  slotAt: string;
  direction: "earlier" | "later";
  /** An exact slot to move to instead, as an ISO string: how Undo puts a post back. */
  to?: string;
}
export type RescheduleResult = { ok: true; slotAt: string } | { ok: false; message: string };

// The publisher re-checks freshness 30 minutes before a slot, so an earlier move keeps that gap.
const FRESHNESS_GAP_MS = 30 * 60_000;

/**
 * Move one booked post to the previous or next free slot, through the publisher's own move,
 * which takes the publication's lock and checks quota. Refused if the slot on screen is stale.
 */
export async function reschedule(input: Reschedule): Promise<RescheduleResult> {
  try {
    const rt = await runtime("action");
    const id = VideoId.parse(input.videoId);
    const platform = Platform.parse(input.platform);
    const row = (
      await rt.db.query<{
        idempotency_key: string;
        slot_at: Date;
        status: string;
        brand_id: string;
      }>(
        `SELECT p.idempotency_key,p.slot_at,p.status,v.brand_id FROM publications p JOIN videos v ON v.id=p.video_id
 WHERE p.video_id=$1 AND p.platform=$2 AND p.mode=$3`,
        [id, platform, rt.mode],
      )
    ).rows[0];
    if (!row || +row.slot_at !== +new Date(input.slotAt) || row.status !== "scheduled")
      return { ok: false, message: STALE.replace("hold and package", "slot") };
    const pub = publisher(rt);
    if (input.to) {
      const at = await pub.move(row.idempotency_key, new Date(input.to));
      revalidatePath("/", "layout");
      return { ok: true, slotAt: at.toISOString() };
    }
    if (input.direction === "later") {
      const at = await pub.move(row.idempotency_key);
      revalidatePath("/", "layout");
      return { ok: true, slotAt: at.toISOString() };
    }
    const brand = await getBrand(rt.db, BrandId.parse(row.brand_id));
    const after = new Date(+rt.clock.now() + FRESHNESS_GAP_MS);
    const earlier = (await slots(rt.db, brand!.profile, platform, after))
      .filter((s) => +s.at < +row.slot_at)
      .reverse()
      .slice(0, 8);
    for (const slot of earlier) {
      try {
        const at = await pub.move(row.idempotency_key, slot.at);
        revalidatePath("/", "layout");
        return { ok: true, slotAt: at.toISOString() };
      } catch {
        // Taken or out of quota; try the one before it.
      }
    }
    return {
      ok: false,
      message: "No earlier free slot at least 30 minutes from now. It stays where it is.",
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    return {
      ok: false,
      message:
        message === "Publication cannot move"
          ? "This post is already on its way to the platform and cannot move."
          : message.startsWith("No free slot")
            ? "No later free slot with quota in the next year."
            : "Move not confirmed. Refresh to check the current slot.",
    };
  }
}

/** Set a desired pause value, never toggle based on stale client state. */
export async function switchPublishing(data: FormData) {
  const rt = await runtime("action");
  await setPublishingPaused(rt.db, data.get("intent") !== "resume", rt.clock.now());
  revalidatePath("/", "layout");
}

/** Change the brand's future approval policy. */
export async function autonomy(data: FormData) {
  const rt = await runtime("action");
  await setBrandAutonomy(
    rt.db,
    BrandId.parse(data.get("brand")),
    AutonomyMode.parse(data.get("mode")),
    rt.clock.now(),
  );
  revalidatePath("/", "layout");
}

/** Pause one destination, retaining its credentials and independent sibling. */
export async function pause(data: FormData) {
  const rt = await runtime("action");
  await rt.db.transaction(async (tx) => {
    const a = await getAccount(tx, AccountId.parse(data.get("id")));
    if (a.mode !== rt.mode || a.status !== "active") throw new Error("Account changed");
    await pauseAccount(tx, a, "Paused by operator", rt.clock.now());
  });
  revalidatePath("/", "layout");
}

/** Attach or resume a fake destination in dry run. Real accounts connect through /oauth/start. */
export async function connectFake(data: FormData) {
  const rt = await runtime("action");
  if (rt.mode !== "dry_run") throw new Error("Fake accounts exist only in dry run");
  const account = await ensureAccount(
    rt.db,
    BrandId.parse(data.get("brand")),
    Platform.parse(data.get("platform")),
    "dry_run",
  );
  if (account.mode !== "dry_run") throw new Error("This destination holds a live account");
  if (account.status === "paused")
    await rt.db.transaction((tx) => resumeDemoAccount(tx, account, rt.clock.now()));
  await publisher(rt).checkHealth(account.id);
  revalidatePath("/", "layout");
}

/** Change slot selection for future bookings only, just as studio results --slots does. */
export async function resultSlots(data: FormData) {
  const rt = await runtime("action");
  const enabled = data.get("slots");
  if (enabled !== "on" && enabled !== "off") throw new Error("Invalid slot setting");
  if (!(await setResultSlots(rt.db, BrandId.parse(data.get("brand")), enabled === "on")))
    throw new Error("Brand unavailable");
  revalidatePath("/results");
}
