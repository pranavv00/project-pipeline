// The Today board's rules, kept free of React so they can be tested on their own.
import type { ActiveState } from "@studio/core";
import type { BoardCard } from "@studio/db";
import { recent, type Tone } from "../../ui/tone";

export type Card = BoardCard & {
  name: string;
  slug: string;
  zone: string;
  /** The state an approval moves to, as decided by the shared operator helpers. */
  approve: ActiveState | null;
  /** Set while an optimistic change waits for the server. */
  syncing?: string;
};

export type LaneKey = "ideas" | "needs" | "making" | "scheduled" | "posted";
export const LANES: {
  key: LaneKey;
  title: string;
  tone: Tone;
  empty: string;
  emptyHint: string;
}[] = [
  {
    key: "needs",
    title: "Needs you",
    tone: "attention",
    empty: "Nothing needs you",
    emptyHint: "When a topic, video or post is held for you, it lands here with the reason.",
  },
  {
    key: "ideas",
    title: "Ideas",
    tone: "pending",
    empty: "No ideas waiting",
    emptyHint: "Research adds them here before the editor rules on them.",
  },
  {
    key: "making",
    title: "Being made",
    tone: "working",
    empty: "Nothing in production",
    emptyHint: "Approved topics move here while agents write, render and review.",
  },
  {
    key: "scheduled",
    title: "Scheduled",
    tone: "booked",
    empty: "Nothing booked",
    emptyHint: "Reviewed videos get the next free slot and wait here.",
  },
  {
    key: "posted",
    title: "Posted today",
    tone: "done",
    empty: "Nothing posted yet today",
    emptyHint: "Posts land here once the platform confirms they are public.",
  },
];

/** Which lane a video belongs in. A video posted today may also appear in Posted today. */
export function laneOf(c: Pick<Card, "state" | "posts">): LaneKey | undefined {
  if (
    c.state === "needs_human" ||
    c.posts.some((p) => p.status === "held" || p.status === "failed")
  )
    return "needs";
  if (c.state === "candidate") return "ideas";
  if (c.state === "scheduled") return "scheduled";
  if (!["failed", "published", "measured"].includes(c.state)) return "making";
  return undefined;
}

/** The cards in each lane. Posted today holds every video with a post confirmed today. */
export function group(cards: Card[]) {
  const lanes: Record<LaneKey, Card[]> = {
    ideas: [],
    needs: [],
    making: [],
    scheduled: [],
    posted: [],
  };
  for (const c of cards) {
    const lane = laneOf(c);
    if (lane) lanes[lane].push(c);
    if (c.posts.some((p) => p.today)) lanes.posted.push(c);
  }
  // Same urgency, then same reason together, so a run of alike decisions reads as one group.
  lanes.needs.sort((a, b) => urgency(a) - urgency(b));
  const seen = new Map<string, number>();
  for (const c of lanes.needs) if (!seen.has(heldWhy(c))) seen.set(heldWhy(c), seen.size);
  lanes.needs.sort(
    (a, b) => urgency(a) - urgency(b) || seen.get(heldWhy(a))! - seen.get(heldWhy(b))!,
  );
  return lanes;
}

/**
 * Which decision comes first: the one closest to going out. A held post is already late, a held
 * video is next in line for a slot, and a topic has not been made yet. The sort is stable, so
 * each group keeps the server's oldest-first order.
 */
export function urgency(c: Pick<Card, "state" | "held_from">) {
  if (c.state !== "needs_human") return 0;
  return c.held_from === "candidate" ? 2 : 1;
}

/** The day's totals: videos per lane, and platform posts counted on their own. */
export function totals(cards: Card[]) {
  const lanes = group(cards);
  const posts = cards.flatMap((c) => c.posts);
  return {
    ideas: lanes.ideas.length,
    needs: lanes.needs.length,
    making: lanes.making.length,
    scheduled: lanes.scheduled.length,
    posted: lanes.posted.length,
    postsPublic: posts.filter((p) => p.today).length,
    postsHeld: posts.filter((p) => p.status === "held" || p.status === "failed").length,
    postsBooked: posts.filter((p) => p.status === "scheduled").length,
  };
}

const HOLDS: Record<string, string> = {
  review_exhausted: "Review failed three times",
  reviewer_unavailable: "Reviewer unavailable",
  reviewer_unsure: "Reviewer unsure",
  sensitive_topic: "Sensitive topic",
  budget_exceeded: "Over its budget",
  stale_topic: "Topic went stale",
  publish_unconfirmed: "Post not confirmed public",
  stage_failed: "A production step keeps failing",
  operator_correction: "Waiting for your correction",
};
/** Why a video is held, in a few words. */
export function holdWords(c: Pick<Card, "hold_reason" | "held_from">) {
  if (!c.hold_reason) return "Held";
  if (c.hold_reason === "awaiting_approval")
    return c.held_from === "candidate" ? "Topic sign-off" : "Final sign-off";
  return HOLDS[c.hold_reason] ?? c.hold_reason.replaceAll("_", " ");
}

/** Why a card is in the queue: the hold's reason, or the post that did not go out. */
export function heldWhy(c: Pick<Card, "state" | "posts" | "hold_reason" | "held_from">) {
  if (c.state === "needs_human") return holdWords(c);
  return c.posts.some((p) => p.status === "failed") ? "Post failed" : "Post held";
}

/**
 * The recorded reason without what the screen already says: the check's own name ("quality: …")
 * sits beside it as a score, and the sensitive-topic preamble repeats the heading.
 */
export function holdDetail(detail: string | null) {
  if (!detail) return "";
  const said = detail
    .replace(/^(facts|originality|policy|brand[_ ]fit|quality|sameness):\s*/i, "")
    .replace(/^Sensitive topic, so it needs you\.\s*/i, "")
    // The card shows these commands on their own, ready to copy.
    .replace(/\s*Only you can fix this\. See the words with pnpm .*$/s, "");
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : "";
}

const RELEASE: Record<ActiveState, string> = {
  candidate: "Send back to the editor",
  approved: "Rewrite the script",
  scripted: "Plan the scenes again",
  planned: "Render again",
  rendered: "Package again",
  packaged: "Run the review again",
  reviewed: "Approve video",
  scheduled: "Check it is public again",
};
/** The button label for a permitted release target. */
export function actionLabel(c: Pick<Card, "approve" | "held_from">, target: ActiveState) {
  if (target === c.approve) return c.held_from === "candidate" ? "Approve topic" : "Approve video";
  return RELEASE[target];
}

/** The review said no three times. Judging the same video again rarely helps, so a change leads. */
export const needsChange = (c: Parameters<typeof changeTargets>[0] & Pick<Card, "hold_reason">) =>
  c.hold_reason === "review_exhausted" && changeTargets(c).length > 0;

/** What a decided card says while its decision waits and travels, true whether or not the worker runs. */
export function decidedWords(to: ActiveState, approved: boolean, soon: boolean, working: boolean) {
  if (!working)
    return (approved ? "Approved." : "Sent back.") + " It waits for the worker to start.";
  if (to === "reviewed") return "Approved. Booking a slot" + (soon ? " shortly." : ".");
  if (approved) return "Approved. Writing starts" + (soon ? " shortly." : ".");
  return "Sent back. Starting again.";
}

/** Where a video being made is: its step, or that nothing moves until the worker starts. */
export function makingWords(
  c: Pick<Card, "syncing" | "activity" | "progress_at" | "state">,
  working: boolean,
  now: Date,
) {
  if (c.syncing) return c.syncing;
  // Work started from the command line reports its progress without the worker.
  if (!working && !recent(c.progress_at, +now)) return "Waiting for the worker to start";
  return c.activity ?? STAGES[stageIndex(c.state)]?.label ?? "Waiting";
}

/** What happens after the operator says yes, in one line, so the choice is never a guess. */
export function consequence(
  c: Pick<Card, "state" | "held_from" | "approve" | "targets" | "hold_reason" | "filmed">,
  working = true,
) {
  return outcome(c) + (working ? "" : " It starts once the worker is running.");
}
function outcome(c: Parameters<typeof consequence>[0]) {
  if (c.state !== "needs_human")
    return "Check the account, then the post is tried again at its next slot.";
  if (c.approve && c.targets.includes(c.approve))
    return c.held_from === "candidate"
      ? "Approve it and the writer starts. You see the finished video before anything posts."
      : "Approve it and it takes the next free slot on each platform.";
  if (c.filmed && c.hold_reason === "operator_correction")
    return c.held_from === "candidate"
      ? "Bring another clip, or reject this one with a reason."
      : "Correct the words and the reel is made again, or reject it with a reason.";
  if (needsChange(c))
    return "Say what to change and it is made again. Another review judges the video as it is.";
  if (c.targets.includes("packaged"))
    return "The reviewer looks at it again. It comes back to you only if it is still unsure.";
  return "Send it back to a stage, or reject it with a reason.";
}

/** The release that runs the review again, if this hold permits it. */
export const retryTarget = (c: Pick<Card, "targets">) =>
  c.targets.includes("packaged") ? ("packaged" as const) : undefined;

/** Where "ask for a change" can send a held video: new scenes over the same words, or new words too. */
export function changeTargets(c: Pick<Card, "state" | "held_from" | "targets" | "filmed">) {
  // An idea has nothing made yet to change, and no agent reads a note about a filmed clip.
  if (c.state !== "needs_human" || c.held_from === "candidate" || c.filmed) return [];
  return (["scripted", "approved"] as const).filter((t) => c.targets.includes(t));
}

/**
 * How to correct the words of a filmed clip the reviewer sent back, or undefined for any other
 * hold. Nothing in the app changes a transcript, so these are the commands that do. A clip that
 * does not suit the brand goes back to being an idea, and no new words would help it.
 */
export function wordCommands(c: Pick<Card, "id" | "filmed" | "hold_reason" | "held_from">) {
  if (!c.filmed || c.hold_reason !== "operator_correction" || c.held_from === "candidate")
    return undefined;
  const edit = "studio edit --video " + c.id;
  return {
    list: `pnpm ${edit} --words | cut -f2 > words.txt`,
    correct: `pnpm ${edit} --correct words.txt`,
  };
}

/** What the board's six stages look like for a video being made. */
export const STAGES: { state: ActiveState; label: string }[] = [
  { state: "approved", label: "Script" },
  { state: "scripted", label: "Scenes" },
  { state: "planned", label: "Render" },
  { state: "rendered", label: "Package" },
  { state: "packaged", label: "Review" },
  { state: "reviewed", label: "Slot" },
];
/** The stage index a video in production is on, from 0. */
export const stageIndex = (state: string) => STAGES.findIndex((s) => s.state === state);

/** A slot or post time in the brand's zone: "18:30", or "Tue 18:30" when it is not today. */
export function slotLabel(at: Date | string | null | undefined, zone: string, now: Date) {
  if (!at) return "—";
  const d = new Date(at);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(x);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
  if (day(d) === day(now)) return time;
  const tomorrow = day(new Date(+now + 86_400_000)) === day(d);
  if (tomorrow) return "Tomorrow " + time;
  return (
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short" }).format(d) + " " + time
  );
}

/** "12 min", "3 h", "2 d": a compact age for card corners. */
export function shortAge(at: Date | string | null | undefined, now: Date) {
  if (!at) return "";
  const m = Math.max(0, Math.floor((+now - +new Date(at)) / 60000));
  if (m < 1) return "now";
  if (m < 60) return m + " min";
  if (m < 48 * 60) return Math.floor(m / 60) + " h";
  return Math.floor(m / 1440) + " d";
}

/** Compact counts: 980, 5.4k, 1.2M. */
export function compact(n: number) {
  return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(
    n,
  );
}

export { sourceWords } from "../../ui/format";

/** The six review checks, in the reviewer's order. */
export const CHECKS: { key: string; name: string }[] = [
  { key: "facts", name: "Facts" },
  { key: "originality", name: "Originality" },
  { key: "policy", name: "Policy" },
  { key: "brand_fit", name: "Brand fit" },
  { key: "quality", name: "Quality" },
  { key: "sameness", name: "Sameness" },
];

/** The checks that scored under four, lowest first: what kept the review from passing. */
export function lowChecks(scores: Record<string, { score: number; reason: string } | undefined>) {
  return CHECKS.flatMap(({ key, name }) => {
    const s = scores[key];
    return s && s.score < 4 ? [{ key, name, score: s.score, reason: s.reason }] : [];
  }).sort((a, b) => a.score - b.score);
}

const STATE_WORDS: Record<string, string> = {
  candidate: "Idea",
  approved: "Approved",
  scripted: "Script written",
  planned: "Scenes planned",
  rendered: "Rendered",
  packaged: "Packaged",
  reviewed: "Reviewed",
  scheduled: "Scheduled",
  published: "Posted",
  measured: "Measured",
  needs_human: "Held for you",
  failed: "Stopped",
};
/** A video state as the operator says it. */
export const stateWords = (state: string | null | undefined) =>
  state ? (STATE_WORDS[state] ?? state.replaceAll("_", " ")) : "";
