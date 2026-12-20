"use server";
// https://nextjs.org/docs/app/getting-started/updating-data
// https://nextjs.org/docs/app/api-reference/functions/revalidatePath
import { revalidatePath } from "next/cache";
import { AccountId, ActiveState, AutonomyMode, BrandId, Platform, VideoId } from "@studio/core";
import {
  ensureAccount,
  getAccount,
  getVideoPosition,
  IllegalTransitionError,
  latestPackageId,
  pauseAccount,
  queueTransaction,
  resumeDemoAccount,
  setBrandAutonomy,
  setPublishingPaused,
} from "@studio/db";
// Imported by path so the Next bundle does not pull in the Temporal worker.
import { decideVideo } from "../../../packages/workflows/src/publishing/operator";
import { publisher, runtime } from "./runtime";

export interface Decision {
  id: string;
  revision: number;
  packageId: string | null;
  /** "approve", "reject" or the active state to release the video to. */
  target: string;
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
    const rt = await runtime();
    const id = VideoId.parse(input.id);
    const decision =
      input.target === "reject"
        ? { type: "reject" as const, reason: input.reason?.trim() ?? "" }
        : input.target === "approve"
          ? { type: "approve" as const }
          : { type: "release" as const, to: ActiveState.parse(input.target) };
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

/** Set a desired pause value, never toggle based on stale client state. */
export async function switchPublishing(data: FormData) {
  const rt = await runtime();
  await setPublishingPaused(rt.db, data.get("intent") !== "resume", rt.clock.now());
  revalidatePath("/", "layout");
}

/** Change the brand's future approval policy. */
export async function autonomy(data: FormData) {
  const rt = await runtime();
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
  const rt = await runtime();
  await rt.db.transaction(async (tx) => {
    const a = await getAccount(tx, AccountId.parse(data.get("id")));
    if (a.mode !== rt.mode || a.status !== "active") throw new Error("Account changed");
    await pauseAccount(tx, a, "Paused by operator", rt.clock.now());
  });
  revalidatePath("/", "layout");
}

/** Attach or resume a fake destination in dry run. Real accounts connect through /oauth/start. */
export async function connectFake(data: FormData) {
  const rt = await runtime();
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
