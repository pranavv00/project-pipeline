"use client";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  ExternalLink,
  PenLine,
  RotateCcw,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import type { ActiveState } from "@studio/core";
import { Platform, platformName } from "../../ui/icons";
import { Menu, Tooltip, type MenuEntry } from "../../ui/overlays";
import { Button, cx } from "../../ui/parts";
import { publicationTone, publicationWords, scoreTone, tone as toneClass } from "../../ui/tone";
import {
  STAGES,
  actionLabel,
  changeTargets,
  compact,
  lowChecks,
  needsChange,
  retryTarget,
  slotLabel,
  stageIndex,
  type Card as CardData,
} from "./model";

export type Act =
  | { kind: "decide"; target: ActiveState | "approve" | "reject"; reason?: string }
  | { kind: "move"; platform: string; direction: "earlier" | "later" };

/** The small form open under a decision: why to reject it, or what to change. */
export type Asking = "reject" | "change";

/** What the decision parts share: the card, and how to act on it. */
export interface CardProps {
  card: CardData;
  asking: Asking | null;
  reason: string;
  onAct: (card: CardData, act: Act) => void;
  onAsk: (card: CardData, form: Asking | null) => void;
  onReason: (card: CardData, text: string) => void;
}

/**
 * The review in one line: the checks that kept it from passing, named, with their scores. The
 * detail panel has all six with the reviewer's reasons.
 */
export function ReviewLine({
  scores,
}: {
  scores: Record<string, { score: number; reason: string }>;
}) {
  const low = lowChecks(scores);
  if (!low.length) return <p className="card-review-line faint">All six checks scored 4 or 5</p>;
  return (
    <p className="card-review-line">
      {low.map((c, i) => (
        <span key={c.key} className={toneClass(scoreTone(c.score))}>
          {i > 0 && <span className="faint"> · </span>}
          <span className="tone-text">
            {c.name} <span className="figure">{c.score}</span>
            <span className="faint">/5</span>
          </span>
        </span>
      ))}
    </p>
  );
}

/** The six production stages, the current one lit. */
export function Stages({ state }: { state: string }) {
  const at = stageIndex(state);
  return (
    <div
      className="stages"
      aria-label={`Stage ${at + 1} of ${STAGES.length}: ${STAGES[at]?.label ?? state}`}
    >
      {STAGES.map((s, i) => (
        <span key={s.state} className={cx("stage", i < at && "done", i === at && "now")} />
      ))}
    </div>
  );
}

/** A video's platform posts: time, status, link, slot moves, first numbers or why it is held. */
export function Posts({
  card: c,
  now,
  onAct,
}: {
  card: CardData;
  now: Date;
  onAct: CardProps["onAct"];
}) {
  return (
    <ul className="posts" role="list">
      {c.posts.map((p) => {
        const movable = p.status === "scheduled" && c.state === "scheduled" && !c.syncing;
        return (
          <li key={p.platform} className={toneClass(publicationTone(p.status))}>
            <Platform platform={p.platform} />
            <span className="post-time figure">
              {slotLabel(p.confirmed_at ?? p.slot_at, c.zone, now)}
            </span>
            <span className="post-status tone-text">{publicationWords(p.status)}</span>
            {p.platform_url?.startsWith("https://") && (
              <a
                className="post-link"
                href={p.platform_url}
                target="_blank"
                rel="noreferrer"
                aria-label={"Open on " + platformName(p.platform)}
              >
                <ExternalLink aria-hidden="true" />
              </a>
            )}
            {movable && (
              <span className="post-move">
                <Tooltip content={"Earlier slot on " + platformName(p.platform)} shortcut="[">
                  <button
                    className="btn btn-ghost btn-sm btn-icon"
                    aria-label={"Move " + platformName(p.platform) + " earlier"}
                    data-action="earlier"
                    onClick={() =>
                      onAct(c, { kind: "move", platform: p.platform, direction: "earlier" })
                    }
                  >
                    <ChevronLeft aria-hidden="true" />
                  </button>
                </Tooltip>
                <Tooltip content={"Later slot on " + platformName(p.platform)} shortcut="]">
                  <button
                    className="btn btn-ghost btn-sm btn-icon"
                    aria-label={"Move " + platformName(p.platform) + " later"}
                    data-action="later"
                    onClick={() =>
                      onAct(c, { kind: "move", platform: p.platform, direction: "later" })
                    }
                  >
                    <ChevronRight aria-hidden="true" />
                  </button>
                </Tooltip>
              </span>
            )}
            {p.status === "confirmed" && (
              <span className="post-numbers">
                {p.first?.stats.views != null ? (
                  <>
                    <b className="figure">{compact(p.first.stats.views)}</b> views at{" "}
                    {p.first.checkpoint}
                  </>
                ) : (
                  <>
                    First numbers{" "}
                    {slotLabel(
                      new Date(+new Date(p.confirmed_at!) + 86_400_000),
                      c.zone,
                      now,
                    ).replace("Tomorrow", "tomorrow")}
                  </>
                )}
              </span>
            )}
            {(p.status === "held" || p.status === "failed") && p.status_reason && (
              <span className="post-reason">{p.status_reason}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The decision buttons: the one approval or retry the helpers allow, Reject, and the rest in a menu. */
export function Actions({
  card: c,
  onAct,
  onAsk,
  asking,
  size = "sm",
  quiet = false,
}: Pick<CardProps, "card" | "onAct" | "onAsk" | "asking"> & {
  size?: "sm" | "md" | "lg";
  /** In a row: only the decision at the top of the screen gets the bright button. */
  quiet?: boolean;
}) {
  if (c.state !== "needs_human" || c.syncing) return null;
  const targets = [...c.targets].reverse();
  const primary = c.approve && targets.includes(c.approve) ? c.approve : undefined;
  const retry = retryTarget(c);
  const others = targets.filter((t) => t !== primary && t !== retry);
  const menu: MenuEntry[] = [
    ...(retry && primary
      ? [
          {
            label: "Run the review again",
            icon: RotateCcw,
            shortcut: "V",
            onSelect: () => onAct(c, { kind: "decide", target: retry }),
          },
        ]
      : []),
    ...others.map((t) => ({
      label: actionLabel(c, t),
      icon: RotateCcw,
      onSelect: () => onAct(c, { kind: "decide", target: t }),
    })),
    {
      label: "Reject with a reason…",
      icon: X,
      shortcut: "X",
      danger: true,
      separated: true,
      onSelect: () => onAsk(c, "reject"),
    },
  ];
  const fix = !primary && needsChange(c);
  const change = changeTargets(c).length > 0 && (
    <Tooltip content="Say what to change and have it made again" shortcut="C">
      <Button
        variant={fix && !quiet ? "primary" : "default"}
        size={size}
        icon={PenLine}
        data-action="change"
        aria-expanded={asking === "change"}
        onClick={() => onAsk(c, asking === "change" ? null : "change")}
      >
        Ask for a change
      </Button>
    </Tooltip>
  );
  return (
    <div className="card-actions">
      {fix && change}
      {primary ? (
        <Tooltip content={actionLabel(c, primary)} shortcut="A">
          <Button
            variant={quiet ? "default" : "primary"}
            size={size}
            icon={Check}
            data-action="approve"
            onClick={() => onAct(c, { kind: "decide", target: "approve" })}
          >
            {actionLabel(c, primary)}
          </Button>
        </Tooltip>
      ) : retry ? (
        <Tooltip content="Run the review again" shortcut="V">
          <Button
            variant={quiet || fix ? "default" : "primary"}
            size={size}
            icon={RotateCcw}
            data-action="retry"
            onClick={() => onAct(c, { kind: "decide", target: retry })}
          >
            Run the review again
          </Button>
        </Tooltip>
      ) : null}
      {!fix && change}
      <Tooltip content="Reject with a reason" shortcut="X">
        <Button
          variant="quiet-danger"
          size={size}
          data-action="reject"
          aria-expanded={asking === "reject"}
          onClick={() => onAsk(c, asking === "reject" ? null : "reject")}
        >
          Reject
        </Button>
      </Tooltip>
      <Menu
        label={"More actions for " + c.topic}
        trigger={
          <button
            className="btn btn-ghost btn-sm btn-icon"
            aria-label={"More actions for " + c.topic}
            data-action="more"
          >
            <Ellipsis aria-hidden="true" />
          </button>
        }
        items={menu}
      />
    </div>
  );
}

type FormProps = Pick<CardProps, "card" | "reason" | "onAct" | "onAsk" | "onReason">;

export function RejectForm({ card: c, reason, onAct, onAsk, onReason }: FormProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      className="reject"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim()) onAct(c, { kind: "decide", target: "reject", reason: reason.trim() });
        else input.current?.focus();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onAsk(c, null);
      }}
    >
      <label className="sr-only" htmlFor={"reason-" + c.id}>
        Why reject {c.topic}?
      </label>
      <input
        ref={input}
        id={"reason-" + c.id}
        name="reason"
        className="input"
        autoFocus
        autoComplete="off"
        placeholder="Why reject it? Kept with the video"
        value={reason}
        onChange={(e) => onReason(c, e.target.value)}
      />
      <div className="reject-row">
        <span className="faint">
          <kbd className="kbd">↵</kbd> reject · <kbd className="kbd">Esc</kbd> cancel
        </span>
        <Button size="sm" variant="danger" type="submit" disabled={!reason.trim()}>
          Reject
        </Button>
      </div>
    </form>
  );
}

const CHANGE = {
  scripted: { label: "The pictures", hint: "Same words, new scenes." },
  approved: { label: "The words too", hint: "A new script, then new scenes." },
};

/** Send a video back with a note. The agents that remake it read the note as an instruction. */
export function ChangeForm({ card: c, reason, onAct, onAsk, onReason }: FormProps) {
  const targets = changeTargets(c);
  const [to, setTo] = useState(targets[0]);
  if (!to) return null;
  const send = () => {
    if (reason.trim()) onAct(c, { kind: "decide", target: to, reason: reason.trim() });
  };
  return (
    <form
      className="reject"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onAsk(c, null);
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
      }}
    >
      <label htmlFor={"change-" + c.id}>What should change?</label>
      <textarea
        id={"change-" + c.id}
        name="change"
        className="input"
        rows={3}
        maxLength={2000}
        autoFocus
        placeholder="Move the last caption up so the source credit can be read"
        value={reason}
        onChange={(e) => onReason(c, e.target.value)}
      />
      <div className="reject-row">
        <fieldset className="change-what">
          <legend className="sr-only">What to make again</legend>
          {targets.map((t) => (
            <label key={t} title={CHANGE[t].hint}>
              <input
                type="radio"
                name={"to-" + c.id}
                checked={to === t}
                onChange={() => setTo(t)}
              />
              {CHANGE[t].label}
            </label>
          ))}
          <span className="faint">{CHANGE[to].hint}</span>
        </fieldset>
        <Button size="sm" onClick={() => onAsk(c, null)}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={!reason.trim()}>
          Send back
        </Button>
      </div>
    </form>
  );
}
