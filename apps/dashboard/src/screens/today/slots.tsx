import { publicationWords, type Tone } from "../../ui/tone";

export interface SlotGroup {
  slug: string;
  name: string;
  /** Publishing paused for this brand or for all of them. */
  paused: boolean;
  slots: {
    platform: string;
    time: string;
    at: string;
    status: string | null;
    videoId: string | null;
    /** The account's status for this platform, if one is attached in this mode. */
    account: string | null;
  }[];
}

/** What an empty or booked slot means, as a tone and a few words. */
export function slotState(
  s: SlotGroup["slots"][number],
  paused: boolean,
  now: Date,
): { tone: Tone; words: string; open?: boolean; past?: boolean } {
  if (s.status) {
    const words = publicationWords(s.status);
    const tone: Tone =
      s.status === "confirmed"
        ? "done"
        : s.status === "scheduled"
          ? "booked"
          : s.status === "held"
            ? "attention"
            : s.status === "failed"
              ? "danger"
              : "working";
    return { tone, words };
  }
  if (+new Date(s.at) < +now) return { tone: "neutral", words: "Passed unfilled", past: true };
  if (paused) return { tone: "pending", words: "Open, publishing paused" };
  if (s.account !== "active")
    return {
      tone: "attention",
      words: s.account ? "Account " + s.account.replace("_", " ") : "No account connected",
    };
  return { tone: "neutral", words: "Open", open: true };
}

/** One brand's posting day in a few words: what went wrong first, else what is booked and next. */
export function slotDay(group: SlotGroup, now: Date): { tone: Tone; words: string } {
  if (!group.slots.length) return { tone: "neutral", words: "No posts planned today" };
  const states = group.slots.map((s) => ({ s, state: slotState(s, group.paused, now) }));
  const wrong = states.find((x) => x.state.tone === "attention" || x.state.tone === "danger");
  if (wrong) return { tone: wrong.state.tone, words: wrong.s.time + " " + wrong.state.words };
  const posted = states.filter((x) => x.s.status === "confirmed").length;
  const next = states
    .filter((x) => x.s.status === "scheduled" && +new Date(x.s.at) > +now)
    .sort((a, b) => +new Date(a.s.at) - +new Date(b.s.at));
  const parts = [
    posted && posted + " posted",
    next.length && `${next.length} booked, next at ${next[0]!.s.time}`,
  ].filter(Boolean);
  if (parts.length) return { tone: "neutral", words: parts.join(", ") };
  return { tone: "neutral", words: group.paused ? "Publishing is paused" : "Nothing booked yet" };
}

type Placed = {
  group: SlotGroup;
  slot: SlotGroup["slots"][number];
  state: ReturnType<typeof slotState>;
};

/** Today's slots as counts in words, and the next post to go out. */
export function slotSummary(groups: SlotGroup[], now: Date) {
  const all: Placed[] = groups.flatMap((group) =>
    group.slots.map((slot) => ({ group, slot, state: slotState(slot, group.paused, now) })),
  );
  const count = (f: (p: Placed) => boolean) => all.filter(f).length;
  const next = all
    .filter((p) => p.slot.status === "scheduled" && +new Date(p.slot.at) > +now)
    .sort((a, b) => +new Date(a.slot.at) - +new Date(b.slot.at))[0];
  return {
    all,
    public: count((p) => p.slot.status === "confirmed"),
    booked: count((p) => p.slot.status === "scheduled"),
    trouble: count((p) => p.state.tone === "attention" || p.state.tone === "danger"),
    open: count((p) => !!p.state.open),
    next,
  };
}
