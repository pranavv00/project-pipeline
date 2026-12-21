"use client";
import {
  Check,
  ChevronDown,
  Keyboard,
  PanelRight,
  RefreshCw,
  RotateCcw,
  WifiOff,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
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
import { Dialog, Menu, Tooltip } from "../../ui/overlays";
import { Banner, Kbd, cx } from "../../ui/parts";
import { tone as toneClass } from "../../ui/tone";
import { UpdatedAgo, useCommands, useLive, type Command } from "../../ui/shell-client";
import { Actions, Posts, RejectForm, ReviewLine, Stages, type Act } from "./card";
import { Cover } from "./cover";
import { DetailPanel } from "./detail";
import {
  STAGES,
  actionLabel,
  consequence,
  group,
  holdWords,
  retryTarget,
  shortAge,
  slotLabel,
  stageIndex,
  totals,
  type Card,
} from "./model";
import { slotState, slotSummary, type SlotGroup } from "./slots";
import { useDecisions } from "./use-decisions";

export interface TodayProps {
  initial: Card[];
  now: string;
  heading: string;
  brands: { slug: string; name: string; waiting: number }[];
  selected?: string;
  groups: SlotGroup[];
  openId?: string;
  detail: VideoDetail | null;
}

const SHORTCUTS: [string[], string][] = [
  [["A"], "Approve"],
  [["X"], "Reject, with a reason"],
  [["V"], "Run the review again"],
  [["Z"], "Undo, while the note at the bottom shows"],
  [["↓", "↑"], "Next or previous decision"],
  [["Enter"], "Open everything about it: script, scenes, review, history"],
  [["Esc"], "Close it, or cancel"],
  [["R"], "Refresh now"],
  [["⌘", "K"], "Search, jump anywhere, or run any action"],
  [["G", "T"], "Go to Today (A Autopilot, B Brain, S Styles, C Controller, O Accounts)"],
  [["?"], "Show these shortcuts"],
];

type Shared = {
  reasons: Record<string, string>;
  rejecting: string | null;
  onAct: (c: Card, act: Act) => void;
  onOpen: (c: Card) => void;
  onKey: (e: KeyboardEvent<HTMLElement>, c: Card) => void;
  onFocus: (c: Card) => void;
  onReject: (c: Card, on: boolean) => void;
  onReason: (c: Card, text: string) => void;
};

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
  const { cards, run: decideCard } = useDecisions(props.initial, {
    onRefused: (c) => refusedRef.current(c),
  });
  const lanes = useMemo(() => group(cards), [cards]);
  const sum = useMemo(() => totals(cards), [cards]);
  const queue = lanes.needs;
  const [focusId, setFocusId] = useState<string | undefined>();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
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
        if (act.target === "reject") {
          setRejecting(null);
          setReasons(({ [c.id]: _, ...rest }) => rest);
        }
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
      if (e.key === "x") return (handled(), setRejecting(c.id));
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
          setRejecting(c.id);
          focusDecision(c.id);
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
  }, [queue, cards, run, focusDecision, openCard]);
  useCommands("today", commands);

  const open = openId ? cards.find((c) => c.id === openId) : undefined;
  const brandName = props.brands.find((b) => b.slug === props.selected)?.name;
  const slots = useMemo(() => slotSummary(props.groups, now), [props.groups, now]);
  const shared: Shared = {
    reasons,
    rejecting,
    onAct: run,
    onOpen: openCard,
    onKey,
    onFocus: (c) => setFocusId(c.id),
    onReject: (c, on) => {
      setRejecting(on ? c.id : null);
      if (!on) focusDecision(c.id);
    },
    onReason: (c, text) => setReasons((r) => ({ ...r, [c.id]: text })),
  };
  const current = focusId && queue.some((c) => c.id === focusId) ? focusId : queue[0]?.id;

  return (
    <div className={cx("today", openId && "with-panel")}>
      <div className="today-main">
        <header className="today-head">
          <div className="today-title">
            <div className="today-date">
              <span>{props.heading}</span>
              <BrandPicker brands={props.brands} selected={props.selected} />
            </div>
            <h1>
              {queue.length ? (
                <>
                  <span className="figure today-count">{queue.length}</span>{" "}
                  {queue.length === 1 ? "thing needs you" : "things need you"}
                </>
              ) : (
                "Nothing needs you"
              )}
            </h1>
          </div>
          <div className="page-meta">
            <UpdatedAgo />
            <Tooltip content="Refresh now" shortcut="R">
              <button
                className="btn btn-ghost btn-sm btn-icon"
                aria-label="Refresh now"
                onClick={live.refresh}
              >
                <RefreshCw aria-hidden="true" className={cx(live.refreshing && "spinning")} />
              </button>
            </Tooltip>
            <Tooltip content="Keyboard shortcuts" shortcut="?">
              <button
                className="btn btn-ghost btn-sm btn-icon kbd-help"
                aria-label="Keyboard shortcuts"
                onClick={() => setHelp(true)}
              >
                <Keyboard aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        </header>

        {!live.online && (
          <Banner tone="pending" icon={WifiOff}>
            <b>The server is not answering.</b> What you see is from <UpdatedAgo prefix="" />.
            Decisions wait until it is back.
          </Banner>
        )}

        {queue.length ? (
          <div
            className="queue"
            ref={listRef}
            role="list"
            aria-label="Waiting for you, oldest first"
          >
            {queue.map((c, i) => (
              <Decision
                key={c.id}
                card={c}
                hero={i === 0}
                now={now}
                tabbable={current === c.id}
                flash={flash === c.id}
                {...shared}
              />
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
          onClose={closeCard}
          onAct={run}
          onReject={(c) => {
            setRejecting(c.id);
            focusDecision(c.id);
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

/** The brand filter as one quiet menu beside the date. The choice lives in the URL. */
function BrandPicker({ brands, selected }: { brands: TodayProps["brands"]; selected?: string }) {
  const router = useRouter();
  if (brands.length < 2) return null;
  const name = brands.find((b) => b.slug === selected)?.name ?? "All brands";
  return (
    <Menu
      align="start"
      label="Show one brand"
      trigger={
        <button className="brand-picker" aria-label={"Showing " + name + ". Change brand"}>
          {name}
          <ChevronDown aria-hidden="true" />
        </button>
      }
      items={[
        { label: "All brands", onSelect: () => router.push("/today", { scroll: false }) },
        ...brands.map((b) => ({
          label: b.name + (b.waiting ? ` · ${b.waiting} waiting` : ""),
          onSelect: () =>
            router.push("/today?brand=" + encodeURIComponent(b.slug), { scroll: false }),
        })),
      ]}
    />
  );
}

/** One thing waiting for the operator. The first is the hero; the rest are rows with the same actions. */
function Decision({
  card: c,
  hero,
  now,
  tabbable,
  flash,
  reasons,
  rejecting,
  onAct,
  onOpen,
  onKey,
  onFocus,
  onReject,
  onReason,
}: Shared & { card: Card; hero: boolean; now: Date; tabbable: boolean; flash: boolean }) {
  const review = c.reviews.find((r) => r.package_artifact_id === c.package_id) ?? c.reviews[0];
  const held = c.state === "needs_human";
  const why = held
    ? holdWords(c)
    : c.posts.some((p) => p.status === "failed")
      ? "Post failed"
      : "Post held";
  const platforms = [...new Set(c.posts.map((p) => p.platform))];
  return (
    <article
      role="listitem"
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
          <span className="decision-why">{why}</span>
          <span>{c.name}</span>
          {platforms.map((p) => (
            <Platform key={p} platform={p} label={false} />
          ))}
          <span className="figure">held {shortAge(c.updated_at, now)}</span>
        </p>
        <h2 className={cx("decision-title", hero ? "clamp-3" : "clamp-2")}>{c.topic}</h2>
        {/* A held post explains itself in its post line below; a held video says why here. */}
        {held && c.state_detail && (
          <p className={cx("decision-detail", !hero && "clamp-1")}>{c.state_detail}</p>
        )}
        {hero && held && c.held_from === "candidate" && c.verdict_reason && (
          <p className="decision-note">Why the editor picked it: {c.verdict_reason}</p>
        )}
        {review && c.held_from !== "candidate" && <ReviewLine scores={review.scores} />}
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
                  onReject={onReject}
                  rejecting={rejecting === c.id}
                  size={hero ? "lg" : "sm"}
                />
              ) : (
                <a
                  className={cx("btn", hero ? "btn-primary btn-lg" : "btn-sm")}
                  href={"/accounts?brand=" + c.slug}
                >
                  Check the account
                </a>
              )}
              <button
                className={cx("btn btn-ghost decision-more", hero ? "" : "btn-sm")}
                onClick={() => onOpen(c)}
              >
                Details
              </button>
            </div>
            {hero && <p className="decision-then">{consequence(c)}</p>}
            {rejecting === c.id && (
              <RejectForm
                card={c}
                reason={reasons[c.id] ?? ""}
                onAct={onAct}
                onReject={onReject}
                onReason={onReason}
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
  open: boolean;
  onToggle: (open: boolean) => void;
  onOpen: (c: Card) => void;
}) {
  const parts: [string, number, string][] = [
    ["ideas", sum.ideas, sum.ideas === 1 ? "idea" : "ideas"],
    ["making", sum.making, "being made"],
    ["scheduled", sum.scheduled, "booked"],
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
                          {c.name} ·{" "}
                          {c.syncing ??
                            c.activity ??
                            STAGES[stageIndex(c.state)]?.label ??
                            "Waiting"}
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
                        <span className="day-item-sub">
                          {c.name}
                          {c.score != null && (
                            <>
                              {" · score "}
                              <span className="figure">{c.score.toFixed(2)}</span>
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="faint">No ideas waiting. Research adds them once a day.</p>
              )}
            </div>
            <div className="day-group">
              <h3>Slots today</h3>
              <ul className="day-list" role="list">
                {groups.map((g) => (
                  <li key={g.slug} className="day-slots">
                    <span className="day-item-title">{g.name}</span>
                    <span className="day-item-sub">
                      {g.slots.length === 0 && "No slots today"}
                      {g.slots.map((s, i) => {
                        const st = slotState(s, g.paused, now);
                        return (
                          <span key={s.platform + s.time} className={toneClass(st.tone)}>
                            {i > 0 && ", "}
                            <span className="figure">{s.time}</span>{" "}
                            <span className="tone-text">{st.words.toLowerCase()}</span>
                          </span>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
