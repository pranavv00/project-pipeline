import { expect, it } from "vitest";
import type { ActiveState } from "@studio/core";
import {
  lowChecks,
  actionLabel,
  changeTargets,
  consequence,
  decidedWords,
  group,
  heldWhy,
  holdDetail,
  holdWords,
  laneOf,
  makingWords,
  slotLabel,
  stateWords,
  totals,
  wordCommands,
  type Card,
} from "../src/screens/today/model";
import { recent } from "../src/ui/tone";
import { slotDay, slotSummary } from "../src/screens/today/slots";

const now = new Date("2026-12-21T06:00:00Z"); // 11:30 in Kolkata

function card(over: Partial<Omit<Card, "id">> & { id?: string } = {}): Card {
  return {
    id: "v1",
    brand_id: "b1",
    topic: "A topic",
    state: "needs_human",
    held_from: "candidate",
    hold_reason: "awaiting_approval",
    state_detail: null,
    updated_at: now,
    freshness_deadline: null,
    source: null,
    verdict_reason: null,
    candidate_url: null,
    score: null,
    velocity: null,
    outlier_score: null,
    activity: null,
    detail: null,
    progress_at: null,
    revision: 1,
    package_id: null,
    reviewed: false,
    thumbnail: null,
    render: null,
    sensitive: false,
    posts: [],
    reviews: [],
    targets: ["approved", "candidate"] as ActiveState[],
    approve: "approved",
    name: "Tech in 24",
    slug: "demo",
    zone: "Asia/Kolkata",
    ...over,
  } as unknown as Card;
}
const post = (status: string, today = false) =>
  ({
    id: "p",
    video_id: "v1",
    platform: "youtube",
    status,
    status_reason: null,
    slot_at: now,
    confirmed_at: now,
    slot_reason: null,
    platform_url: null,
    today,
    first: null,
  }) as unknown as Card["posts"][number];

it("puts each card in one lane, and a video posted today also in Posted today", () => {
  expect(laneOf(card())).toBe("needs");
  expect(laneOf(card({ state: "candidate" }))).toBe("ideas");
  expect(laneOf(card({ state: "scripted" }))).toBe("making");
  expect(laneOf(card({ state: "scheduled" }))).toBe("scheduled");
  // A held post needs the operator even while the video is scheduled.
  expect(laneOf(card({ state: "scheduled", posts: [post("held")] }))).toBe("needs");
  const split = card({
    id: "v2",
    state: "scheduled",
    posts: [post("confirmed", true), post("scheduled")],
  });
  const lanes = group([split]);
  expect(lanes.scheduled.map((c) => c.id)).toEqual(["v2"]);
  expect(lanes.posted.map((c) => c.id)).toEqual(["v2"]);
});

it("counts videos and platform posts separately", () => {
  const t = totals([
    card(),
    card({ id: "v2", state: "scheduled", posts: [post("confirmed", true), post("scheduled")] }),
  ]);
  expect(t).toMatchObject({
    needs: 1,
    scheduled: 1,
    posted: 1,
    postsPublic: 1,
    postsBooked: 1,
    postsHeld: 0,
  });
});

it("names the checks that kept a review from passing, lowest first", () => {
  const scores = {
    facts: { score: 3, reason: "One figure is unsourced" },
    originality: { score: 5, reason: "" },
    policy: { score: 2, reason: "Reads as advice" },
    brand_fit: { score: 4, reason: "" },
    quality: { score: 5, reason: "" },
    sameness: { score: 4, reason: "" },
  };
  expect(lowChecks(scores).map((c) => c.name + " " + c.score)).toEqual(["Policy 2", "Facts 3"]);
  expect(
    lowChecks({ ...scores, facts: { score: 4, reason: "" }, policy: { score: 5, reason: "" } }),
  ).toEqual([]);
});

it("offers to run the review again in the same words as the CLI", () => {
  const unsure = card({ held_from: "packaged", hold_reason: "reviewer_unsure", approve: null });
  expect(actionLabel(unsure, "packaged")).toBe("Run the review again");
  expect(actionLabel(card(), "approved")).toBe("Approve topic");
});

it("speaks plain words, never raw state names", () => {
  expect(holdWords(card())).toBe("Topic sign-off");
  expect(holdWords(card({ held_from: "packaged" }))).toBe("Final sign-off");
  expect(holdWords(card({ hold_reason: "stage_failed" }))).not.toMatch(/_/);
  expect(stateWords("needs_human")).toBe("Held for you");
  expect(slotLabel(new Date("2026-12-21T13:00:00Z"), "Asia/Kolkata", now)).toBe("18:30");
  expect(slotLabel(new Date("2026-12-22T13:00:00Z"), "Asia/Kolkata", now)).toBe("Tomorrow 18:30");
});

it("sums today's slots in words and names the next post", () => {
  const at = (h: number) => new Date(+now + h * 3600_000).toISOString();
  const slot = (time: string, h: number, status: string | null, account = "active") => ({
    platform: "youtube",
    time,
    at: at(h),
    status,
    videoId: status ? "v" + time : null,
    account,
  });
  const sum = slotSummary(
    [
      {
        slug: "a",
        name: "Tech in 24",
        paused: false,
        slots: [
          slot("09:30", -2, "confirmed"),
          slot("14:00", 3, "scheduled"),
          slot("13:00", 2, "scheduled"),
          slot("18:00", 6, null),
        ],
      },
      {
        slug: "b",
        name: "Khel Abhi",
        paused: false,
        slots: [slot("12:00", 1, "held"), slot("20:00", 8, null, "auth_error")],
      },
    ],
    now,
  );
  expect(sum).toMatchObject({ public: 1, booked: 2, trouble: 2, open: 1 });
  expect(sum.next?.slot.time).toBe("13:00");
  expect(sum.next?.group.name).toBe("Tech in 24");
});

it("keeps alike decisions together without letting them jump a more urgent one", () => {
  const held = (id: string, hold_reason: string, held_from = "packaged") =>
    card({ id, hold_reason, held_from } as Partial<Card>);
  const { needs } = group([
    held("topic", "awaiting_approval", "candidate"),
    held("a1", "review_failed"),
    held("b1", "awaiting_approval"),
    held("a2", "review_failed"),
  ]);
  expect(needs.map((c) => c.id)).toEqual(["a1", "a2", "b1", "topic"]);
  expect(heldWhy(needs[0]!)).not.toBe(heldWhy(needs[2]!));
});

it("shows a hold's own words without the check name or the repeated preamble", () => {
  expect(holdDetail("quality: the closing caption hides the credit")).toBe(
    "The closing caption hides the credit",
  );
  expect(holdDetail("Sensitive topic, so it needs you. Names a minor.")).toBe("Names a minor.");
  expect(holdDetail("Ratio 4:3 is wrong")).toBe("Ratio 4:3 is wrong");
  expect(holdDetail(null)).toBe("");
});

it("says a brand's posting day in one phrase, trouble first", () => {
  const slot = (time: string, status: string | null, account: string | null = "active") => ({
    platform: "youtube",
    time,
    at: `2026-12-21T${time}:00+05:30`,
    status,
    videoId: null,
    account,
  });
  const day = (...slots: ReturnType<typeof slot>[]) =>
    slotDay({ slug: "demo", name: "Tech in 24", paused: false, slots }, now).words;
  expect(day()).toBe("No posts planned today");
  expect(day(slot("08:00", "confirmed"), slot("18:30", "scheduled"))).toBe(
    "1 posted, 1 booked, next at 18:30",
  );
  expect(day(slot("18:30", "scheduled"), slot("21:00", null, null))).toBe(
    "21:00 No account connected",
  );
});

it("offers a change only where something is already made", () => {
  const targets: ActiveState[] = ["candidate", "approved", "scripted", "planned"];
  expect(changeTargets(card({ held_from: "packaged", targets }))).toEqual(["scripted", "approved"]);
  expect(
    changeTargets(card({ held_from: "approved", targets: ["candidate", "approved"] })),
  ).toEqual(["approved"]);
  expect(changeTargets(card({ held_from: "candidate", targets }))).toEqual([]);
  expect(changeTargets(card({ held_from: "packaged", targets, filmed: true }))).toEqual([]);
  expect(changeTargets(card({ state: "scheduled", held_from: null, targets: [] }))).toEqual([]);
});

it("points to a change, not another review, once the review has failed for good", () => {
  const held = card({ held_from: "packaged", approve: null, targets: ["scripted", "packaged"] });
  expect(consequence({ ...held, hold_reason: "review_exhausted" })).toContain("Say what to change");
  expect(consequence({ ...held, hold_reason: "reviewer_unavailable" })).toContain(
    "looks at it again",
  );
});

it("never says work starts while the worker is off", () => {
  expect(recent(null, +now)).toBe(false);
  expect(recent(new Date(+now - 60_000), +now)).toBe(true);
  expect(recent(new Date(+now - 31 * 60_000), +now)).toBe(false);

  expect(decidedWords("approved", true, false, true)).toBe("Approved. Writing starts.");
  for (const [to, approved] of [
    ["approved", true],
    ["reviewed", true],
    ["scripted", false],
  ] as const) {
    const words = decidedWords(to, approved, false, false);
    expect(words).toContain("waits for the worker");
    expect(words).not.toMatch(/starts\.|Booking/);
  }
  expect(consequence(card(), false)).toContain("once the worker is running");

  const made = card({ state: "approved", activity: "Checking the release notes" });
  expect(makingWords(made, true, now)).toBe("Checking the release notes");
  expect(makingWords(made, false, now)).toBe("Waiting for the worker to start");
  // The command line can be making it without the worker.
  expect(makingWords({ ...made, progress_at: now }, false, now)).toBe("Checking the release notes");
});

it("gives a clip held over its words the commands that correct them, once", () => {
  const id = "0b7f1c52-0000-4000-8000-000000000001";
  const held = card({
    id,
    filmed: true,
    held_from: "approved",
    hold_reason: "operator_correction",
    state_detail: `The reviewer sent your words back: the price is wrong. Only you can fix this. See the words with pnpm studio edit --video ${id} --words, then correct them with pnpm studio edit --video ${id} --correct <file>.`,
  });
  expect(wordCommands(held)).toEqual({
    list: `pnpm studio edit --video ${id} --words | cut -f2 > words.txt`,
    correct: `pnpm studio edit --video ${id} --correct words.txt`,
  });
  expect(holdDetail(held.state_detail)).toBe(
    "The reviewer sent your words back: the price is wrong.",
  );
  // New words cannot make a clip suit the brand, and nobody's words are in a written video.
  expect(wordCommands({ ...held, held_from: "candidate" })).toBeUndefined();
  expect(wordCommands({ ...held, filmed: false })).toBeUndefined();
});
