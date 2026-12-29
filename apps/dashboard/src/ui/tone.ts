/**
 * The one place a status becomes a colour. Every screen maps through these functions, so a colour
 * means the same thing everywhere:
 *
 *   attention  the operator must act         working  an agent is working on it
 *   pending    waiting, or going stale       booked   booked for later
 *   done       done and confirmed            danger   failed, rejected, destructive, live
 *   neutral    idle, empty, simulated, not configured
 */
export type Tone = "attention" | "working" | "pending" | "booked" | "done" | "danger" | "neutral";
export const TONES: readonly Tone[] = [
  "attention",
  "working",
  "pending",
  "booked",
  "done",
  "danger",
  "neutral",
];
export const TONE_MEANING: Record<Tone, string> = {
  attention: "Needs you. The operator must act.",
  working: "Being worked on by an agent or the publisher.",
  pending: "Waiting on a check, or going stale.",
  booked: "Booked for later.",
  done: "Done and confirmed: posted, healthy, passed, online.",
  danger: "Failed, rejected, broken, destructive, or live publishing.",
  neutral: "Idle, empty, simulated or not configured.",
};

/** Class name for a tone; pair it with a part's own class. */
export const tone = (t: Tone) => "tone-" + t;

/** A platform publication's status. */
export function publicationTone(status: string): Tone {
  switch (status) {
    case "scheduled":
      return "booked";
    case "publishing":
    case "uploaded":
    case "published":
      return "working";
    case "confirmed":
      return "done";
    case "held":
      return "attention";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

/** Plain words for a publication status, as the operator reads it. */
export function publicationWords(status: string): string {
  return (
    {
      scheduled: "Scheduled",
      publishing: "Uploading",
      uploaded: "Uploaded",
      published: "Checking it is public",
      confirmed: "Public",
      held: "Held",
      failed: "Failed",
      cancelled: "Cancelled",
    }[status] ?? status
  );
}

/** A connected account's status. */
export function accountTone(status: string | undefined): Tone {
  if (status === "active") return "done";
  if (status === "paused") return "pending";
  if (!status) return "neutral";
  return "attention";
}

/** One reviewer score from 1 to 5. Under 4 sends a video back. */
export function scoreTone(score: number): Tone {
  return score >= 4 ? "done" : score === 3 ? "pending" : "danger";
}

/** The worker checks in every minute while it runs. Silence for this long means it is off. */
export const WORKER_SILENT_MS = 30 * 60_000;
/** Whether something did its work recently: the worker's heartbeat, or a video's own progress. */
export const recent = (at: Date | string | number | null | undefined, now: number) =>
  at != null && now - +new Date(at) <= WORKER_SILENT_MS;

/** How fresh a reading is: fine, ageing, or stale. */
export function freshnessTone(ageMs: number | null, staleAfterMs: number): Tone {
  if (ageMs === null) return "neutral";
  if (ageMs > staleAfterMs) return "danger";
  if (ageMs > staleAfterMs / 2) return "pending";
  return "done";
}
