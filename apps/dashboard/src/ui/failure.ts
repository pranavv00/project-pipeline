// What went wrong, for the person at the screen. The database keeps the full text for whoever
// fixes it; a path, an error class or a setting's name helps nobody decide what to do next.
import type { PublicationHold } from "@studio/db";

/** Paths, file names, error classes and codes, setting names, JSON and ids. */
const INTERNAL = new RegExp(
  [
    String.raw`(?:^|[\s("'\x60])(?:~|\.{1,2}|[A-Za-z]:)?[/\\][\w.@-]+[/\\]`,
    String.raw`\b[\w-]+\.(?:json|[mc]?[jt]sx?|sql|mp4|wav)\b`,
    String.raw`\b[A-Z]\w*(?:Error|Exception)\b`,
    String.raw`\bE[A-Z]{4,}\b`,
    String.raw`\b[A-Z]{2,}(?:_[A-Z]+)+\b`,
    String.raw`\bagent (?:unavailable|over budget|gave invalid output)`,
    String.raw`[{}]|\[\s*["{]`,
    String.raw`\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-`,
  ].join("|"),
);

const agent = (role: string) => "The " + role.toLowerCase().replaceAll("_", " ");
/** Failures Studio raises itself, in the words of what happened. */
const KNOWN: [RegExp, (role: string) => string][] = [
  [/\b(\w+) agent unavailable\b/, (r) => agent(r) + " did not answer."],
  [/\b(\w+) agent gave invalid output\b/, (r) => agent(r) + " gave an answer Studio cannot use."],
  [/\b(\w+) agent over budget\b/, (r) => agent(r) + " used up its budget."],
  [/^Duplicate of [0-9a-f-]{36}$/, () => "The same story as another item."],
];

export interface Failure {
  /** In plain words, for the card. */
  said: string;
  /** The recorded text, folded under "Technical detail", when it says more than `said` can. */
  technical?: string;
}

/** The first sentence in plain words. Text written for people comes back whole and unfolded. */
export function failure(detail: string | null | undefined): Failure {
  const text = detail?.trim() ?? "";
  if (!INTERNAL.test(text)) return { said: text };
  const first = /^.*?[.!?](?=\s|$)/s.exec(text)?.[0];
  const plain = first && !INTERNAL.test(first) ? first : undefined;
  let known: string | undefined;
  for (const [pattern, say] of KNOWN) {
    const found = pattern.exec(text);
    if (found) {
      known = say(found[1] ?? "");
      break;
    }
  }
  return {
    said: [plain, known].filter(Boolean).join(" ") || "This step could not finish.",
    technical: text,
  };
}

const POST_HOLDS: Record<PublicationHold, string> = {
  paused: "Publishing was paused when its time came.",
  account: "Its account is not connected.",
  auth: "The platform refused the sign-in. Connect the account again.",
  brand: "Its brand is paused.",
  quota: "The platform allows no more posts for now.",
  refused: "The platform refused the post.",
  processing: "The platform could not finish processing the video.",
  preflight: "The video file did not pass the last check before sending.",
  review: "The video has no passing review for what would be posted.",
  stale: "The topic was too old by the time it could go out.",
  state: "The video changed before the post went out.",
  unknown: "The platform did not say whether it went out. Studio looks before it sends again.",
  lookup_failed: "Studio could not look up whether it went out. Check the account.",
  absent: "Studio looked and did not find it on the platform.",
  unpublished: "It is uploaded, but not public.",
  unconfirmed: "It was sent, but Studio cannot see it in public yet.",
  unexplained: "It stopped without a recorded reason. Check the platform before anything else.",
};
/** Why a post is held or failed, from the code stored with it. */
export const postHold = (reason: string) =>
  (POST_HOLDS as Record<string, string | undefined>)[reason] ?? failure(reason).said;
