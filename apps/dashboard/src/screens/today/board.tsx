"use client";
import { Check, ChevronDown, Keyboard, PanelRight, PenLine, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import type { VideoDetail } from "@studio/db";
import { Platform, platformName } from "../../ui/icons";
import { Dialog } from "../../ui/overlays";
import { Kbd, cx } from "../../ui/parts";
import { failure } from "../../ui/failure";
import { Reason } from "../../ui/reason";
import { ScreenHeader } from "../../ui/screen-header";
import { recent, tone as toneClass } from "../../ui/tone";
import { useCommands, useLive, type Command } from "../../ui/shell-client";
import {
  Actions,
  ChangeForm,
  Posts,
  RejectForm,
  ReviewLine,
  Stages,
  type Act,
  type Asking,
} from "./card";
import { Cover } from "./cover";
import { DetailPanel } from "./detail";
import { draftKey, keepDraft, readDrafts, type Drafts } from "./drafts";
import {
  actionLabel,
  changeTargets,
  consequence,
  group,
  heldWhy,
  holdDetail,
  makingWords,
  retryTarget,
  shortAge,
  slotLabel,
  totals,
  type Card,
} from "./model";
import { slotDay, slotSummary, type SlotGroup } from "./slots";
import { useDecisions } from "./use-decisions";
import { WordFix } from "./word-fix";
import { WorkerNotice } from "./worker-notice";

export interface TodayProps {
  initial: Card[];
  now: string;
  heading: string;
  brands: { slug: string; name: string; waiting: number }[];
  selected?: string;
  groups: SlotGroup[];
  openId?: string;
  detail: VideoDetail | null;
  /** The dashboard is on the shared Postgres, so the worker can run beside it. */
  shared: boolean;
}

const SHORTCUTS: [string[], string][] = [
  [["A"], "Approve"],
  [["C"], "Ask for a change, with a note"],
  [["X"], "Reject, with a reason"],
  [["V"], "Run the review again"],
  [["Z"], "Undo, while the note at the bottom shows"],
  [["↓", "↑"], "Next or previous decision"],
  [["Enter"], "Open everything about it: script, scenes, review, history"],
  [["Esc"], "Close it, or cancel"],
  [["R"], "Refresh now"],
  [["⌘", "K"], "Search, jump anywhere, or run any action"],
  [
    ["G", "T"],
    "Go to Today (A Autopilot, R Results, Y Your clip, H Shorts, P Podcast, B Brain, S Styles, C Controller, O Accounts)",
  ],
  [["?"], "Show these shortcuts"],
];

type Shared = {
  /** The worker is running, so a decision starts work at once. */
  working: boolean;
  shared: boolean;
  drafts: Drafts;
  asking: { id: string; form: Asking } | null;
  onAct: (c: Card, act: Act) => void;
  onOpen: (c: Card) => void;
  onKey: (e: KeyboardEvent<HTMLElement>, c: Card) => void;
  onFocus: (c: Card) => void;
  onAsk: (c: Card, form: Asking | null) => void;
  onDraft: (key: string, text: string) => void;
};

const tab = () => sessionStorage;

/**
 * Today, built around one job: decide what is waiting. The next decision fills the screen with its
 * video, why it is held and the actions; the rest wait in a short list below it. The rest of the
 * day (ideas, videos being made, booked and posted) is one line that opens on demand.
 */
export function TodayBoard(props: TodayProps) {
  const now = useMemo(() => new Date(props.now), [props.now]);
  const router = useRouter();
  const live = useLive();
  const refusedRef = useRef<(c: Card) => void>(() => {});
  const [drafts, setDrafts] = useState<Drafts>({});
  // After the first paint, which must match the server's.
  useEffect(() => setDrafts((typed) => ({ ...readDrafts(tab), ...typed })), []);
  const setDraft = useCallback((key: string, text: string) => {
    keepDraft(tab, key, text);
    setDrafts((all) => ({ ...all, [key]: text }));
  }, []);
  const working = recent(live.heartbeat, live.now);
  const { cards, run: decideCard } = useDecisions(props.initial, working, {
    onRefused: (c) => refusedRef.current(c),
    // Only now: Undo or a refusal must find the words where they were typed.
    onSaved: (c) => {
      setDraft(draftKey(c.id, "reject"), "");
      setDraft(draftKey(c.id, "change"), "");
    },
  });
  const lanes = useMemo(() => group(cards), [cards]);
  const sum = useMemo(() => totals(cards), [cards]);
  const queue = lanes.needs;
  const [focusId, setFocusId] = useState<string | undefined>();
  const [asking, setAsking] = useState<Shared["asking"]>(null);
  const [openId, setOpenId] = useState<string | undefined>(props.openId);
  const [help, setHelp] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dayRef = useRef<HTMLElement>(null);

  useEffect(() => setOpenId(props.openId), [props.openId]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [flash]);

  // Decisions that move up the queue glide into place. Off under prefers-reduced-motion.
  const rects = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    root.querySelectorAll<HTMLElement>("[data-decision]").forEach((el) => {
      const top = el.getBoundingClientRect().top;
      next.set(el.dataset.decision!, top);
      const prev = rects.current.get(el.dataset.decision!);
      if (!still && prev !== undefined && Math.abs(prev - top) > 2)
        el.animate([{ transform: `translateY(${prev - top}px)` }, { transform: "none" }], {
          duration: 250,
          easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
        });
    });
    rects.current = next;
  });

  /**
   * An approved video's cover flies from the decision into the day line, so the eye sees where it
   * went. A rejected one drops away instead.
   */
  const fly = useCallback((c: Card, approved: boolean) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = listRef.current?.querySelector<HTMLElement>(`[data-decision="${c.id}"] .cover`);
    const to = dayRef.current?.querySelector<HTMLElement>("[data-day-target]");
    if (!from) return;
    const a = from.getBoundingClientRect();
    const ghost = from.cloneNode(true) as HTMLElement;
    ghost.classList.add("cover-ghost");
    Object.assign(ghost.style, {
      left: a.left + "px",
      top: a.top + "px",
      width: a.width + "px",
      height: a.height + "px",
    });
    document.body.append(ghost);
    let end = "translateY(48px) scale(0.94)";
    if (approved && to) {
      const b = to.getBoundingClientRect();
      const scale = 28 / a.height;
      end = `translate(${b.left - a.left}px, ${b.top + b.height / 2 - a.top - (a.height * scale) / 2}px) scale(${scale})`;
    }
    void ghost
      .animate(
        [
          { transform: "none", opacity: 1 },
          { transform: end, opacity: approved ? 0.85 : 0 },
        ],
        {
          duration: approved ? 520 : 260,
          easing: "cubic-bezier(0.5, 0, 0.2, 1)",
          fill: "forwards",
        },
      )
      .finished.finally(() => {
        ghost.remove();
        if (approved)
          to?.animate([{ transform: "scale(1.2)" }, { transform: "none" }], { duration: 220 });
      });
  }, []);

  const url = useCallback(
    (open?: string) => {
      const q = new URLSearchParams();
      if (props.selected) q.set("brand", props.selected);
      if (open) q.set("open", open);
      const s = q.toString();
      return "/today" + (s ? "?" + s : "");
    },
    [props.selected],
  );
  const openCard = useCallback(
    (c: Card) => {
      setOpenId(c.id);
      router.replace(url(c.id), { scroll: false });
    },
    [router, url],
  );
  // Asking again for a form that is already open must still put the focus in it.
  useEffect(() => {
    if (asking)
      document
        .querySelector<HTMLElement>(`[data-decision="${asking.id}"] :is(textarea, input.input)`)
        ?.focus();
  }, [asking]);

  const focusDecision = useCallback((id: string | undefined) => {
    if (!id) return;
    setFocusId(id);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-decision="${id}"]`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }, []);
  const closeCard = useCallback(() => {
    const id = openId;
    setOpenId(undefined);
    router.replace(url(), { scroll: false });
    if (id && queue.some((c) => c.id === id)) focusDecision(id);
  }, [openId, router, url, queue, focusDecision]);

  refusedRef.current = (c: Card) => {
    setFlash(c.id);
    focusDecision(c.id);
  };
  const run = useCallback(
    (c: Card, act: Act) => {
      if (c.syncing) return;
      if (act.kind === "decide") {
        const i = queue.findIndex((x) => x.id === c.id);
        const next = queue[i + 1] ?? queue[i - 1];
        if (next && next.id !== c.id) focusDecision(next.id);
        // Any decision closes its form. What was typed stays in the draft.
        setAsking((open) => (open?.id === c.id ? null : open));
        fly(c, act.target !== "reject");
      }
      decideCard(c, act);
    },
    [decideCard, focusDecision, fly, queue],
  );

  const onKey = useCallback(
    (e: KeyboardEvent<HTMLElement>, c: Card) => {
      if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = queue.findIndex((x) => x.id === c.id);
      const handled = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "ArrowDown" || e.key === "j")
        return (handled(), focusDecision(queue[i + 1]?.id));
      if (e.key === "ArrowUp" || e.key === "k") return (handled(), focusDecision(queue[i - 1]?.id));
      if (e.key === "Enter" || e.key === "o") return (handled(), openCard(c));
      if (c.syncing || c.state !== "needs_human") return;
      if (e.key === "a" && c.approve && c.targets.includes(c.approve))
        return (handled(), run(c, { kind: "decide", target: "approve" }));
      if (e.key === "x") return (handled(), setAsking({ id: c.id, form: "reject" }));
      if (e.key === "c" && changeTargets(c).length)
        return (handled(), setAsking({ id: c.id, form: "change" }));
      const retry = retryTarget(c);
      if (e.key === "v" && retry) return (handled(), run(c, { kind: "decide", target: retry }));
    },
    [queue, focusDecision, openCard, run],
  );

  // Screen-wide keys: shortcuts sheet, refresh, close the panel.
  useEffect(() => {
    const onDoc = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], dialog, [role=menu]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        setHelp(true);
      } else if (e.key === "r") live.refresh();
      else if (e.key === "Escape" && openId) closeCard();
    };
    document.addEventListener("keydown", onDoc);
    return () => document.removeEventListener("keydown", onDoc);
  }, [live, openId, closeCard]);

  // Everything on the screen is also a command in the palette.
  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    for (const c of queue) {
      if (c.state !== "needs_human" || c.syncing) continue;
      if (c.approve && c.targets.includes(c.approve))
        list.push({
          id: "approve-" + c.id,
          name: actionLabel(c, c.approve) + ": " + c.topic,
          subtitle: c.name,
          section: "Needs you",
          icon: <Check aria-hidden="true" />,
          shortcut: ["A"],
          priority: 50,
          perform: () => run(c, { kind: "decide", target: "approve" }),
        });
      const retry = retryTarget(c);
      if (retry)
        list.push({
          id: "retry-" + c.id,
          name: "Run the review again: " + c.topic,
          subtitle: c.name,
          section: "Needs you",
          icon: <RotateCcw aria-hidden="true" />,
          shortcut: ["V"],
          perform: () => run(c, { kind: "decide", target: retry }),
        });
      list.push({
        id: "reject-" + c.id,
        name: "Reject: " + c.topic,
        subtitle: c.name,
        section: "Needs you",
        icon: <X aria-hidden="true" />,
        shortcut: ["X"],
        perform: () => {
          setFocusId(c.id);
          setAsking({ id: c.id, form: "reject" });
        },
      });
      if (changeTargets(c).length)
        list.push({
          id: "change-" + c.id,
          name: "Ask for a change: " + c.topic,
          subtitle: c.name,
          section: "Needs you",
          icon: <PenLine aria-hidden="true" />,
          shortcut: ["C"],
          perform: () => {
            setFocusId(c.id);
            setAsking({ id: c.id, form: "change" });
          },
        });
    }
    for (const c of cards)
      list.push({
        id: "open-" + c.id,
        name: c.topic,
        subtitle: c.name,
        section: "Videos",
        keywords: c.name,
        icon: <PanelRight aria-hidden="true" />,
        perform: () => openCard(c),
      });
    list.push({
      id: "shortcuts",
      name: "Keyboard shortcuts",
      section: "Help",
      shortcut: ["?"],
      icon: <Keyboard aria-hidden="true" />,
      perform: () => setHelp(true),
    });
    return list;
  }, [queue, cards, run, openCard]);
  useCommands("today", commands);

  const open = openId ? cards.find((c) => c.id === openId) : undefined;
  const brandName = props.brands.find((b) => b.slug === props.selected)?.name;
  const slots = useMemo(() => slotSummary(props.groups, now), [props.groups, now]);
  const shared: Shared = {
    working,
    shared: props.shared,
    drafts,
    asking,
    onAct: run,
    onOpen: openCard,
    onKey,
    onFocus: (c) => setFocusId(c.id),
    onAsk: (c, form) => {
      setAsking(form && { id: c.id, form });
      if (!form) focusDecision(c.id);
    },
    onDraft: setDraft,
  };
  const current = focusId && queue.some((c) => c.id === focusId) ? focusId : queue[0]?.id;

  return (
    <div className={cx("today", openId && "with-panel")}>
      <div className="today-main">
        <ScreenHeader
          name={props.heading}
          path="/today"
          brands={props.brands}
          selected={props.selected}
          title={
            queue.length ? (
              <>
                <span className="hot">{queue.length}</span>{" "}
                {queue.length === 1 ? "thing needs you" : "things need you"}
              </>
            ) : (
              "Nothing needs you"
            )
          }
        />

        {!working && <WorkerNotice shared={props.shared} />}

        {queue.length ? (
          <div
            className="queue"
            ref={listRef}
            role="group"
            aria-label="Waiting for you, most urgent first"
          >
            {queue.map((c, i) => (
              <Fragment key={c.id}>
                {/* Alike decisions share one heading, so a row says only what is its own. */}
                {i > 0 && (i === 1 || heldWhy(queue[i - 1]!) !== heldWhy(c)) && (
                  <h2 className="queue-why">
                    {(i === 1 && heldWhy(queue[0]!) === heldWhy(c) ? "Also: " : "") + heldWhy(c)}
                    <span className="figure">
                      {queue.slice(1).filter((x) => heldWhy(x) === heldWhy(c)).length}
                    </span>
                  </h2>
                )}
                <Decision
                  card={c}
                  hero={i === 0}
                  now={now}
                  tabbable={current === c.id}
                  flash={flash === c.id}
                  {...shared}
                />
              </Fragment>
            ))}
          </div>
        ) : (
          <Calm sum={sum} slots={slots} brand={brandName} selected={props.selected} />
        )}

        {cards.length > 0 && (
          <Day
            ref={dayRef}
            lanes={lanes}
            sum={sum}
            slots={slots}
            groups={props.groups}
            now={now}
            working={working}
            open={dayOpen}
            onToggle={setDayOpen}
            onOpen={openCard}
          />
        )}
      </div>

      {openId && (
        <DetailPanel
          key={openId}
          card={open}
          detail={props.detail && props.detail.video.id === openId ? props.detail : null}
          now={now}
          shared={props.shared}
          onClose={closeCard}
          onAct={run}
          onAsk={(c, form) => {
            // The form takes the focus itself. On a narrow screen this panel would cover it.
            setAsking(form && { id: c.id, form });
            if (matchMedia("(max-width: 1279px)").matches) {
              setOpenId(undefined);
              router.replace(url(), { scroll: false });
            }
          }}
        />
      )}

      <Dialog
        open={help}
        onOpenChange={setHelp}
        title="Keyboard shortcuts"
        description="Everything on Today works from the keyboard. On a decision:"
        width={500}
      >
        <dl className="shortcuts">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={what}>
              <dt>
                {keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </div>
  );
}

/** One thing waiting for the operator. The first is the hero; the rest are rows with the same actions. */
function Decision({
  card: c,
  hero,
  now,
  tabbable,
  flash,
  working,
  shared,
  drafts,
  asking,
  onAct,
  onOpen,
  onKey,
  onFocus,
  onAsk,
  onDraft,
}: Shared & { card: Card; hero: boolean; now: Date; tabbable: boolean; flash: boolean }) {
  const review = c.reviews.find((r) => r.package_artifact_id === c.package_id) ?? c.reviews[0];
  const held = c.state === "needs_human";
  const why = heldWhy(c);
  const form = asking?.id === c.id ? asking.form : null;
  const Form = form === "change" ? ChangeForm : RejectForm;
  const detail = held ? holdDetail(c.state_detail) : "";
  const platforms = [...new Set(c.posts.map((p) => p.platform))];
  return (
    <article
      data-decision={c.id}
      tabIndex={tabbable ? 0 : -1}
      aria-label={why + ": " + c.topic}
      className={cx(
        "decision",
        hero ? "hero" : "row",
        hero && !hasCover(c) && "bare",
        c.syncing && "syncing",
        flash && "flash",
      )}
      onKeyDown={(e) => onKey(e, c)}
      onFocus={(e) => e.target === e.currentTarget && onFocus(c)}
    >
      {(!hero || hasCover(c)) && <Cover card={c} size={hero ? "hero" : "row"} play={hero} />}
      <div className="decision-body">
        <p className="decision-meta">
          {hero && <span className="decision-why">{why}</span>}
          <span>{c.name}</span>
          {platforms.map((p) => (
            <Platform key={p} platform={p} label={false} />
          ))}
          <span>waiting {shortAge(c.updated_at, now)}</span>
        </p>
        <h3 className={cx("decision-title", hero ? "clamp-3" : "clamp-2")}>{c.topic}</h3>
        {/* A held post explains itself in its post line below; a held video says why here. */}
        {detail &&
          (hero ? (
            <Reason text={detail} className="decision-detail" />
          ) : (
            <p className="decision-detail clamp-1">{failure(detail).said}</p>
          ))}
        {held && <WordFix card={c} shared={shared} open={hero} />}
        {hero && held && c.held_from === "candidate" && c.verdict_reason && (
          <p className="decision-note">Why the editor picked it: {c.verdict_reason}</p>
        )}
        {hero && review && c.held_from !== "candidate" && <ReviewLine scores={review.scores} />}
        {!held && c.posts.length > 0 && <Posts card={c} now={now} onAct={onAct} />}
        {c.syncing ? (
          <p className="decision-sync">{c.syncing}</p>
        ) : (
          <>
            <div className="decision-actions">
              {held ? (
                <Actions
                  card={c}
                  onAct={onAct}
                  onAsk={onAsk}
                  asking={form}
                  size={hero ? "lg" : "sm"}
                  quiet={!hero}
                />
              ) : (
                <a
                  className={cx("btn", hero ? "btn-primary btn-lg" : "btn-sm")}
                  href={"/accounts?brand=" + c.slug}
                >
                  Check the account
                </a>
              )}
              {hero && (
                <button className="btn btn-ghost btn-lg decision-more" onClick={() => onOpen(c)}>
                  See everything
                </button>
              )}
            </div>
            {hero && <p className="decision-then">{consequence(c, !held || working)}</p>}
            {form && (
              <Form
                card={c}
                reason={drafts[draftKey(c.id, form)] ?? ""}
                onAct={onAct}
                onAsk={onAsk}
                onReason={(_, text) => onDraft(draftKey(c.id, form), text)}
              />
            )}
          </>
        )}
      </div>
    </article>
  );
}

/** A decision earns a large cover when it has a frame, a render, or the numbers that picked it. */
const hasCover = (c: Card) => !!(c.thumbnail || c.render || c.source);

/** When nothing waits: one calm line, and what happens next and when. */
function Calm({
  sum,
  slots,
  brand,
  selected,
}: {
  sum: ReturnType<typeof totals>;
  slots: ReturnType<typeof slotSummary>;
  brand?: string;
  selected?: string;
}) {
  const next = slots.next;
  const unconnected = slots.all.filter(
    (p) => !p.slot.status && p.slot.account !== "active" && !p.state.past,
  );
  return (
    <section className="calm" aria-label="What happens next">
      <p>
        {next ? (
          <>
            Next, <b>{next.group.name}</b> posts on {platformName(next.slot.platform)} at{" "}
            <b className="figure">{next.slot.time}</b>. Nothing to do until then.
          </>
        ) : sum.making ? (
          <>
            <b className="figure">{sum.making}</b> {sum.making === 1 ? "video is" : "videos are"}{" "}
            being made{brand ? " for " + brand : ""}. Each is reviewed and booked by itself.
          </>
        ) : (
          <>
            Research runs once a day for each brand{brand ? ", " + brand + " included" : ""}. New
            ideas go to the editor first, and come here only if they need you.
          </>
        )}
      </p>
      {unconnected.length > 0 && (
        <p className="calm-warn tone-attention">
          <span className="tone-text">
            {unconnected.length} {unconnected.length === 1 ? "slot has" : "slots have"} no connected
            account, so nothing can post there.
          </span>{" "}
          <a className="link" href={"/accounts" + (selected ? "?brand=" + selected : "")}>
            Open Accounts
          </a>
        </p>
      )}
      <p className="calm-sub">Anything that needs you appears here at once.</p>
    </section>
  );
}

/**
 * The rest of the day in one line: ideas, videos being made, booked and posted, and the next post.
 * It opens on demand into the videos themselves.
 */
function Day({
  ref,
  lanes,
  sum,
  slots,
  groups,
  now,
  working,
  open,
  onToggle,
  onOpen,
}: {
  ref: Ref<HTMLElement>;
  lanes: ReturnType<typeof group>;
  sum: ReturnType<typeof totals>;
  slots: ReturnType<typeof slotSummary>;
  groups: SlotGroup[];
  now: Date;
  working: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  onOpen: (c: Card) => void;
}) {
  const parts: [string, number, string][] = [
    ["ideas", sum.ideas, sum.ideas === 1 ? "idea" : "ideas"],
    ["making", sum.making, "being made"],
    ["scheduled", sum.scheduled, "booked to post"],
    ["posted", sum.posted, "posted"],
  ];
  const videos = [
    ...lanes.posted.map((c) => ({ c, posted: true })),
    ...lanes.scheduled.map((c) => ({ c, posted: false })),
  ];
  return (
    <section className={cx("day", open && "open")} ref={ref} aria-label="The rest of today">
      <button className="day-line" aria-expanded={open} onClick={() => onToggle(!open)}>
        <span className="day-label">Rest of today</span>
        {parts.map(([key, n, words]) => (
          <span
            key={key}
            className="day-part"
            data-day-target={key === "scheduled" ? "" : undefined}
          >
            <b className="figure">{n}</b> {words}
          </span>
        ))}
        {slots.next && (
          <span className="day-part day-next">
            next post <b className="figure">{slots.next.slot.time}</b>
          </span>
        )}
        <ChevronDown aria-hidden="true" className="day-chevron" />
      </button>
      {open && (
        <div className="day-body">
          {videos.length > 0 && (
            <ul className="strip" role="list" aria-label="Booked and posted today">
              {videos.map(({ c, posted }) => {
                const post = posted
                  ? c.posts.find((p) => p.today)
                  : c.posts.find((p) => p.status === "scheduled");
                return (
                  <li key={c.id + (posted ? ":p" : ":s")}>
                    <button
                      className="strip-item"
                      onClick={() => onOpen(c)}
                      aria-label={"Open " + c.topic}
                    >
                      <Cover card={c} size="strip" play={false} />
                    </button>
                    <span className={cx("strip-when", posted ? "tone-done" : "tone-booked")}>
                      <span className="tone-text">{posted ? "Posted" : "Booked"}</span>{" "}
                      <span className="figure">
                        {post ? slotLabel(post.confirmed_at ?? post.slot_at, c.zone, now) : ""}
                      </span>
                    </span>
                    <span className="strip-title clamp-2">{c.topic}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="day-cols">
            <div className="day-group">
              <h3>Being made</h3>
              {lanes.making.length ? (
                <ul className="day-list" role="list">
                  {lanes.making.map((c) => (
                    <li key={c.id}>
                      <button className="day-item" onClick={() => onOpen(c)}>
                        <span className="day-item-title">{c.topic}</span>
                        <Stages state={c.state} />
                        <span className="day-item-sub">
                          {c.name} · {makingWords(c, working, now)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="faint">Nothing in production.</p>
              )}
            </div>
            <div className="day-group">
              <h3>Ideas with the editor</h3>
              {lanes.ideas.length ? (
                <ul className="day-list" role="list">
                  {lanes.ideas.map((c) => (
                    <li key={c.id}>
                      <button className="day-item" onClick={() => onOpen(c)}>
                        <span className="day-item-title">{c.topic}</span>
                        <span className="day-item-sub">{c.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="faint">No ideas waiting. Research adds them once a day.</p>
              )}
            </div>
            <div className="day-group">
              <h3>Posting times</h3>
              <ul className="day-list" role="list">
                {groups.map((g) => {
                  const day = slotDay(g, now);
                  return (
                    <li key={g.slug} className="day-slots">
                      <span className="day-item-title">{g.name}</span>
                      <span className={"day-item-sub " + toneClass(day.tone)}>
                        <span className="tone-text">{day.words}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
