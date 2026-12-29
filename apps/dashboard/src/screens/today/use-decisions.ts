"use client";
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { decide, reschedule } from "../../actions";
import { useToast } from "../../ui/overlays";
import { useLive } from "../../ui/shell-client";
import { failureWords } from "../../ui/connection";
import type { Act } from "./card";
import { decidedWords, type Card } from "./model";

/** How long a decision waits, with Undo on screen, before it is sent. */
export const UNDO_MS = 5000;

interface Change {
  key: number;
  id: string;
  act: Act;
  /** waiting: inside the undo window; sending: on its way; kept: signed out, sent after signing in. */
  phase: "waiting" | "sending" | "kept";
}

const clock = (zone: string, at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));

/** What a card looks like while a change waits or travels. */
function apply(rows: Card[], { id, act, phase }: Change, working: boolean): Card[] {
  return rows.flatMap((c) => {
    if (c.id !== id) return [c];
    if (act.kind === "move") return [{ ...c, syncing: "Moving the slot…" }];
    if (act.target === "reject")
      return phase === "kept"
        ? [{ ...c, syncing: "Rejection kept here. It is sent once you sign in." }]
        : [];
    const to = act.target === "approve" ? c.approve : act.target;
    if (!to) return [c];
    return [
      {
        ...c,
        state: to,
        syncing:
          phase === "kept"
            ? "Kept here. It is sent once you sign in."
            : decidedWords(to, act.target === "approve", phase === "waiting", working),
        hold_reason: null,
        held_from: null,
        state_detail: null,
        targets: [],
        approve: null,
        activity: null,
        detail: null,
        posts: c.posts.filter((p) => p.status !== "held"),
      },
    ];
  });
}

const DONE_WORDS = (c: Card, act: Extract<Act, { kind: "decide" }>) =>
  act.target === "reject"
    ? "Rejected"
    : act.target === "approve"
      ? c.held_from === "candidate"
        ? "Topic approved"
        : "Video approved"
      : act.target === "packaged"
        ? "Sent to review again"
        : "Sent back";

/**
 * Operator decisions with an undo window. A decision shows on the board at once, waits five
 * seconds with Undo (or Z) on screen, then goes to the server through the same checks as the
 * CLI. If the server refuses, the card goes back where it was and the toast says why. Moving a
 * slot is sent at once; its Undo moves the post back to the slot it had.
 *
 * A decision made while signed out is kept, and sent once the operator has signed in again.
 *
 * Anything still waiting is sent when the screen unmounts, and closing the tab asks first.
 */
export function useDecisions(
  initial: Card[],
  working: boolean,
  hooks: { onRefused?: (c: Card) => void; onSaved?: (c: Card) => void } = {},
) {
  const router = useRouter();
  const toast = useToast();
  const { check, connection } = useLive();
  const [changes, setChanges] = useState<Change[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const waiting = useRef(new Map<number, () => void>());
  const mounted = useRef(true);
  const kept = useRef(changes);
  kept.current = changes;
  const next = useRef(1);
  const refused = useRef(hooks.onRefused);
  refused.current = hooks.onRefused;
  const saved = useRef(hooks.onSaved);
  saved.current = hooks.onSaved;

  const cards = useMemo(
    () => changes.reduce((rows, change) => apply(rows, change, working), initial),
    [initial, changes, working],
  );
  const drop = useCallback(
    (key: number) => setChanges((all) => all.filter((x) => x.key !== key)),
    [],
  );

  const send = useCallback(
    async (key: number, c: Card, act: Act) => {
      waiting.current.delete(key);
      setChanges((all) => all.map((x) => (x.key === key ? { ...x, phase: "sending" } : x)));
      try {
        if (act.kind === "move") {
          const pub = c.posts.find((p) => p.platform === act.platform)!;
          const before = new Date(pub.slot_at).toISOString();
          const result = await reschedule({
            videoId: c.id,
            platform: act.platform,
            slotAt: before,
            direction: act.direction,
          });
          if (!result.ok) throw new Refusal(result.message);
          startTransition(() => {
            router.refresh();
            drop(key);
          });
          toast({
            tone: "booked",
            title:
              (act.direction === "earlier" ? "Moved earlier to " : "Moved later to ") +
              clock(c.zone, result.slotAt),
            body: c.topic,
            duration: 6000,
            action: {
              label: "Undo",
              run: () =>
                void reschedule({
                  videoId: c.id,
                  platform: act.platform,
                  slotAt: result.slotAt,
                  direction: act.direction,
                  to: before,
                }).then((r) => {
                  startTransition(() => router.refresh());
                  toast(
                    r.ok
                      ? {
                          tone: "neutral",
                          title: "Moved back to " + clock(c.zone, before),
                          body: c.topic,
                        }
                      : { tone: "attention", title: "Could not move it back", body: r.message },
                  );
                }),
            },
          });
          return;
        }
        const result = await decide({
          id: c.id,
          revision: c.revision,
          packageId: c.package_id,
          target: act.target === "approve" ? "approve" : act.target,
          reason: act.reason,
        });
        if (!result.ok) throw new Refusal(result.message);
        saved.current?.(c);
        startTransition(() => {
          router.refresh();
          drop(key);
        });
      } catch (e) {
        const why = e instanceof Refusal ? "online" : await check();
        // Once the board is gone nothing here can send it again, so say it was not saved.
        if (why === "signed_out" && act.kind === "decide" && mounted.current) {
          waiting.current.set(key, () => void resend.current(key, c, act));
          setChanges((all) => all.map((x) => (x.key === key ? { ...x, phase: "kept" } : x)));
          return;
        }
        drop(key);
        refused.current?.(c);
        toast(
          e instanceof Refusal
            ? {
                tone: "attention",
                title:
                  act.kind === "move"
                    ? "Slot not moved"
                    : "Not saved. The card is back where it was.",
                body: e.message,
              }
            : {
                tone: "danger",
                title: "Not confirmed. The card is back where it was.",
                body: failureWords(why),
              },
        );
      }
    },
    [check, drop, router, toast],
  );
  const resend = useRef(send);
  resend.current = send;

  // Signed in again, in another tab: send what was kept.
  useEffect(() => {
    if (connection !== "online") return;
    for (const { key, phase } of kept.current) if (phase === "kept") waiting.current.get(key)?.();
  }, [connection]);

  const run = useCallback(
    (c: Card, act: Act) => {
      if (c.syncing) return;
      const key = next.current++;
      if (act.kind === "move") {
        setChanges((all) => [...all, { key, id: c.id, act, phase: "sending" }]);
        void send(key, c, act);
        return;
      }
      setChanges((all) => [...all, { key, id: c.id, act, phase: "waiting" }]);
      const commit = () => {
        clearTimeout(timers.current.get(key));
        timers.current.delete(key);
        dismiss();
        void send(key, c, act);
      };
      waiting.current.set(key, commit);
      timers.current.set(key, setTimeout(commit, UNDO_MS));
      const dismiss = toast({
        tone: act.target === "reject" ? "danger" : act.target === "approve" ? "done" : "working",
        title: DONE_WORDS(c, act),
        body: c.topic,
        duration: UNDO_MS,
        countdown: true,
        action: {
          label: "Undo",
          run: () => {
            if (!waiting.current.has(key)) return;
            clearTimeout(timers.current.get(key));
            timers.current.delete(key);
            waiting.current.delete(key);
            drop(key);
          },
        },
      });
    },
    [drop, send, toast],
  );

  // Send anything still waiting when the screen goes away; ask before the tab closes on it.
  useEffect(() => {
    const pending = waiting.current;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (pending.size) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", onUnload);
      for (const commit of [...pending.values()]) commit();
    };
  }, []);

  return { cards, run };
}

class Refusal extends Error {}
