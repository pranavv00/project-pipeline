// This module also runs in the deterministic Temporal workflow bundle.
import type { Account, Publication, PublicationHold } from "@studio/db";
import type { PublishMode } from "@studio/core";

const minute = 60_000;
export const GATE = 30 * minute;
export const IG_GATE = 5 * minute;
export const STALE_CLAIM = 30 * minute;
export const UNKNOWN_RECHECK = 15 * minute;
export const CONFIRM_AFTER = 15 * minute;

const holds = {
  paused: "switch",
  account: "reconnect",
  auth: "reconnect",
  unknown: "lookup",
  unconfirmed: "verify",
  preflight: "operator",
  brand: "operator",
  processing: "operator",
  quota: "operator",
  refused: "operator",
  absent: "operator",
  lookup_failed: "operator",
  unpublished: "operator",
  review: "blocked",
  stale: "blocked",
  state: "blocked",
  unexplained: "blocked",
} as const satisfies Record<PublicationHold, string>;

/** Classify automatic wakeups independently of whether they are due yet. */
export function wakeup(reason: PublicationHold | null) {
  const kind = reason && holds[reason];
  return kind === "switch" || kind === "reconnect" || kind === "lookup" ? kind : null;
}

type Held = Pick<
  Publication,
  "status" | "status_reason" | "project" | "platform_post_id" | "mode" | "updated_at"
>;
type Resume = {
  mode: PublishMode;
  project: string;
  paused: boolean;
} & ({ now: number; operator?: false } | { operator: true });

/** Decide whether a hold can be lifted, or an ambiguous send looked up without resending. */
export function resumable(p: Held, account: Pick<Account, "mode" | "status">, context: Resume) {
  if (
    p.status !== "held" ||
    !p.status_reason ||
    p.mode !== context.mode ||
    account.mode !== context.mode
  )
    return false;
  const kind = holds[p.status_reason];
  if (kind === "lookup") return !context.operator && context.now >= +p.updated_at + UNKNOWN_RECHECK;
  if (context.paused || Boolean(p.platform_post_id) !== (kind === "verify")) return false;
  if (kind === "switch") return !context.operator;
  if (account.status !== "active") return false;
  if (kind === "reconnect") return p.project === context.project;
  return !!context.operator && (kind === "operator" || kind === "verify");
}
