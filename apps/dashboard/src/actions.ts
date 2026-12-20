"use server";
// https://nextjs.org/docs/app/getting-started/updating-data
// https://nextjs.org/docs/app/api-reference/functions/revalidatePath
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  AccountId,
  ActiveState,
  AutonomyMode,
  BrandId,
  Platform,
  VideoId,
  MINUTE,
} from "@studio/core";
import {
  applyVideoEvent,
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
import { consent } from "@studio/publisher";
import { clientFor, publisher, runtime } from "./runtime";

export interface Decision {
  id: string;
  revision: number;
  packageId: string | null;
  target: string;
}

/** Lock the displayed hold and package so an old tab cannot approve a later review. */
export async function decide(input: Decision) {
  try {
    const rt = await runtime();
    const id = VideoId.parse(input.id);
    const event =
      input.target === "reject"
        ? { type: "rejected" as const }
        : { type: "human_released" as const, to: ActiveState.parse(input.target) };
    await queueTransaction(rt.db, async (tx) => {
      await tx.query("SELECT id FROM videos WHERE id=$1 FOR UPDATE", [id]);
      const current = await getVideoPosition(tx, id);
      const { rows } = await tx.query<{ revision: number }>(
        "SELECT max(id) AS revision FROM video_events WHERE video_id=$1",
        [id],
      );
      if (
        current.state !== "needs_human" ||
        rows[0]?.revision !== input.revision ||
        ((await latestPackageId(tx, id)) ?? null) !== input.packageId
      )
        throw new Error("stale");
      await applyVideoEvent(tx, id, event, {
        actor: "operator",
        at: rt.clock.now(),
        idempotencyKey: "dashboard:" + input.revision,
        detail:
          event.type === "rejected" ? "Rejected by operator" : "Operator released to " + event.to,
      });
    });
    revalidatePath("/", "layout");
    return { ok: true } as const;
  } catch (e) {
    return {
      ok: false,
      message:
        e instanceof IllegalTransitionError
          ? e.message
          : "Decision not confirmed. Refresh to check the current hold and package.",
    } as const;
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

type Grant = { id: AccountId; platform: Platform; expires: number; session: string };
const shared = globalThis as typeof globalThis & { studioGrants?: Map<string, Grant> };
const grants = (shared.studioGrants ??= new Map<string, Grant>());
const cookieName = "studio-oauth";
// https://nextjs.org/docs/app/api-reference/functions/cookies
// https://developers.google.com/identity/protocols/oauth2/web-server
/** Pair the consent state with a second browser-only nonce, expiring both in ten minutes. */
export async function connectAccount(data: FormData) {
  const rt = await runtime();
  const platform = Platform.parse(data.get("platform"));
  const brand = BrandId.parse(data.get("brand"));
  if (data.get("mode") !== rt.mode) redirect("/accounts?result=changed");
  const client = clientFor(platform);
  if (rt.mode === "live" && !client) redirect("/accounts?result=configuration");
  const account = await ensureAccount(rt.db, brand, platform, rt.mode);
  if (rt.mode === "dry_run") {
    if (account.mode !== rt.mode) redirect("/accounts?result=changed");
    if (account.status === "paused")
      await rt.db.transaction((tx) => resumeDemoAccount(tx, account, rt.clock.now()));
    await publisher(rt).checkHealth(account.id);
    revalidatePath("/", "layout");
    return;
  }
  const now = +rt.clock.now();
  for (const [key, g] of grants) if (g.expires <= now) grants.delete(key);
  const state = randomUUID(),
    session = randomUUID();
  grants.set(state, { session, platform, id: account.id, expires: now + 10 * MINUTE });
  (await cookies()).set(cookieName, session, {
    httpOnly: true,
    secure: client!.redirectUri.startsWith("https:"),
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  redirect(consent(platform, client!, state));
}

/** Consume the grant once before attempting exchange. Never echo upstream errors or codes. */
export async function finishConsent(data: FormData) {
  const rt = await runtime(),
    jar = await cookies();
  const state = data.get("state"),
    code = data.get("code");
  if (typeof state !== "string" || typeof code !== "string") redirect("/accounts?result=expired");
  const grant = grants.get(state);
  if (
    rt.mode !== "live" ||
    !grant ||
    grant.session !== jar.get(cookieName)?.value ||
    grant.expires <= +rt.clock.now() ||
    !code
  )
    redirect("/accounts?result=expired");
  grants.delete(state);
  jar.delete(cookieName);
  try {
    const service = publisher(rt, { [grant.platform]: clientFor(grant.platform) });
    if (!service.connect) throw new Error("Unavailable");
    await service.connect(grant.id, code, state, state);
  } catch {
    redirect("/accounts?result=failed");
  }
  revalidatePath("/", "layout");
  redirect("/accounts?result=connected");
}
