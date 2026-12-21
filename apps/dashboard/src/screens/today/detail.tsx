"use client";
import { Check, ExternalLink, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { VideoDetail } from "@studio/db";
import { Platform, platformName } from "../../ui/icons";
import { Button, Dot, EmptyState, Skeleton, Status, cx } from "../../ui/parts";
import { publicationTone, publicationWords, scoreTone, tone as toneClass } from "../../ui/tone";
import type { Act } from "./card";
import {
  CHECKS,
  lowChecks,
  LANES,
  actionLabel,
  compact,
  holdWords,
  laneOf,
  retryTarget,
  slotLabel,
  sourceWords,
  stateWords,
  type Card,
} from "./model";

interface ScriptShape {
  workingTitle?: string;
  lines?: {
    id: string;
    beat: string;
    text: string;
    claims?: { text: string; sourceUrl: string }[];
  }[];
  sources?: { url: string; title: string; publisher: string }[];
}
interface ScenesShape {
  scenes?: { id: string; component: string; lineIds: string[]; transition?: string }[];
}

const VERDICT: Record<string, string> = {
  pass: "Passed",
  send_back: "Sent back to fix",
  needs_human: "Unsure, asked for you",
};

const EVENT_WORDS: Record<string, string> = {
  topic_approved: "Topic approved",
  script_written: "Script written",
  scenes_planned: "Scenes planned",
  render_completed: "Rendered",
  visual_check_failed: "Frame check failed",
  package_built: "Packaged",
  review_recorded: "Review recorded",
  review_passed: "Review passed",
  review_sent_back: "Sent back by the reviewer",
  slot_assigned: "Slot booked",
  unscheduled: "Unscheduled",
  publish_confirmed: "Confirmed public",
  metrics_collected: "Numbers collected",
  escalated: "Held for you",
  human_released: "Released by the operator",
  rejected: "Rejected",
  failed: "Failed",
  created: "Created",
};

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="detail-section">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

const when = (at: Date | string, zone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));

/**
 * The detail panel beside the board: the hold and its actions, the video, the review with its six
 * scores and reasons, the posts, the script, the scenes and the history. It opens at once with
 * what the card already knows, and fills in when the server's detail arrives.
 */
export function DetailPanel({
  card,
  detail,
  now,
  onClose,
  onAct,
  onReject,
}: {
  card: Card | undefined;
  detail: VideoDetail | null;
  now: Date;
  onClose: () => void;
  onAct: (c: Card, act: Act) => void;
  onReject: (c: Card) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  const zone = card?.zone ?? "Asia/Kolkata";
  const v = detail?.video;
  const lane = card ? laneOf(card) : undefined;
  const laneInfo = LANES.find((l) => l.key === lane);
  const script = detail?.script as ScriptShape | null;
  const scenes = detail?.scenes as ScenesShape | null;
  const review = detail?.reviews[0];
  const earlier = detail?.reviews.slice(1) ?? [];
  const title = card?.topic ?? v?.topic;
  return (
    <aside
      ref={ref}
      className="detail"
      tabIndex={-1}
      aria-label={"Details: " + (title ?? "video")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="detail-head">
        <div className="detail-meta">
          {card && <span className="card-brand">{card.name}</span>}
          {laneInfo && <Status tone={laneInfo.tone}>{laneInfo.title}</Status>}
          {v?.style && <span className="faint">{v.style}</span>}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={X}
            onClick={onClose}
            className="detail-close"
            title="Close (Esc)"
          >
            Close details
          </Button>
        </div>
        <h2>{title ?? <Skeleton width="80%" height={22} />}</h2>
        {v?.angle && <p className="detail-angle">{v.angle}</p>}
      </header>

      <div className="detail-body">
        {card?.state === "needs_human" && !card.syncing && (
          <div className="detail-hold tone-attention">
            <div className="row">
              <Dot tone="attention" />
              <b>{holdWords(card)}</b>
            </div>
            {card.state_detail && <p>{card.state_detail}</p>}
            <div className="btn-group">
              {card.approve && card.targets.includes(card.approve) && (
                <Button
                  variant="primary"
                  icon={Check}
                  onClick={() => onAct(card, { kind: "decide", target: "approve" })}
                >
                  {actionLabel(card, card.approve)}
                </Button>
              )}
              {retryTarget(card) && (
                <Button
                  icon={RotateCcw}
                  onClick={() => onAct(card, { kind: "decide", target: "packaged" })}
                >
                  Run review again
                </Button>
              )}
              {card.targets
                .filter((t) => t !== card.approve && t !== "packaged")
                .map((t) => (
                  <Button key={t} onClick={() => onAct(card, { kind: "decide", target: t })}>
                    {actionLabel(card, t)}
                  </Button>
                ))}
              <Button variant="quiet-danger" onClick={() => onReject(card)}>
                Reject…
              </Button>
            </div>
          </div>
        )}

        {!detail ? (
          <div className="stack" aria-busy="true" aria-label="Loading details">
            <Skeleton height={220} radius={12} />
            <Skeleton width="40%" />
            <Skeleton />
            <Skeleton width="90%" />
            <Skeleton width="70%" />
          </div>
        ) : (
          <>
            <Section title="Video">
              {detail.renders[0] ? (
                <video
                  className="detail-video"
                  controls
                  preload="metadata"
                  playsInline
                  poster={detail.thumbnail ? "/media/" + detail.thumbnail : undefined}
                  src={"/media/" + detail.renders[0].id}
                />
              ) : detail.thumbnail ? (
                <img
                  className="detail-video"
                  src={"/media/" + detail.thumbnail}
                  alt={"Thumbnail for " + title}
                />
              ) : (
                <div className="detail-placeholder">
                  {v?.state === "candidate" ||
                  v?.state === "approved" ||
                  v?.held_from === "candidate"
                    ? "Not made yet. The video appears here once it is rendered."
                    : "No render on file for this video yet."}
                </div>
              )}
            </Section>

            {(v?.source || v?.verdict_reason) && (
              <Section title="Why this topic">
                <dl className="facts">
                  <div>
                    <dt>Source</dt>
                    <dd>
                      {v.candidate_url?.startsWith("https://") ? (
                        <a className="link" href={v.candidate_url} target="_blank" rel="noreferrer">
                          {sourceWords(v.source)}{" "}
                          <ExternalLink aria-hidden="true" width={12} height={12} />
                        </a>
                      ) : (
                        sourceWords(v.source)
                      )}
                    </dd>
                  </div>
                  {v.outlier_score != null && (
                    <div>
                      <dt>Outlier</dt>
                      <dd className="figure">{v.outlier_score.toFixed(1)}× the channel median</dd>
                    </div>
                  )}
                  {v.velocity != null && (
                    <div>
                      <dt>Velocity</dt>
                      <dd className="figure">{compact(Math.round(v.velocity))} views an hour</dd>
                    </div>
                  )}
                  {v.score != null && (
                    <div>
                      <dt>Score</dt>
                      <dd className="figure">{v.score.toFixed(2)}</dd>
                    </div>
                  )}
                  {v.freshness_deadline && (
                    <div>
                      <dt>Fresh until</dt>
                      <dd>{slotLabel(v.freshness_deadline, zone, now)}</dd>
                    </div>
                  )}
                </dl>
                {v.verdict_reason && <p className="detail-note">{v.verdict_reason}</p>}
              </Section>
            )}

            <Section
              title="Review"
              aside={
                review && (
                  <Status tone={review.verdict === "pass" ? "done" : "attention"}>
                    {review.reviewer === "operator"
                      ? "Signed off by you"
                      : (VERDICT[review.verdict] ?? review.verdict.replaceAll("_", " "))}
                  </Status>
                )
              }
            >
              {review ? (
                <>
                  {review.summary && <p className="detail-note">{review.summary}</p>}
                  <ul className="review" role="list">
                    {CHECKS.map(({ key, name }) => {
                      const s = review.scores[key as keyof typeof review.scores];
                      if (!s) return null;
                      return (
                        <li key={key} className={toneClass(scoreTone(s.score))}>
                          <span className="review-name">{name}</span>
                          <span className="review-score figure">
                            <b>{s.score}</b>/5
                          </span>
                          <span className="review-bar" aria-hidden="true">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <i key={n} className={n <= s.score ? "on" : ""} />
                            ))}
                          </span>
                          {s.reason && <span className="review-reason">{s.reason}</span>}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="faint detail-small">
                    Attempt {review.attempt} · {when(review.created_at, zone)}
                  </p>
                  {earlier.length > 0 && (
                    <details className="disclosure">
                      <summary>Earlier attempts ({earlier.length})</summary>
                      <ul className="attempts" role="list">
                        {earlier.map((r) => (
                          <li key={r.attempt}>
                            <b>Attempt {r.attempt}</b> · {VERDICT[r.verdict] ?? r.verdict} ·{" "}
                            {when(r.created_at, zone)}
                            <span className="faint">
                              {" · "}
                              {lowChecks(r.scores)
                                .map((c) => c.name + " " + c.score)
                                .join(", ") || "every check 4 or 5"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              ) : (
                <p className="detail-placeholder small">
                  {v?.hold_reason === "reviewer_unavailable"
                    ? "The reviewer never ran on this package, so there is nothing to approve. Run the review again or reject it."
                    : "No review yet. The reviewer sees the finished video, its package and sources."}
                </p>
              )}
            </Section>

            {detail.publications.length > 0 && (
              <Section title="Posts">
                <ul className="detail-posts" role="list">
                  {detail.publications.map((p) => (
                    <li key={p.id} className={toneClass(publicationTone(p.status))}>
                      <Platform platform={p.platform} />
                      <div>
                        <b>{platformName(p.platform)}</b>
                        <span className="tone-text"> · {publicationWords(p.status)}</span>
                        <div className="faint detail-small">
                          {p.status === "confirmed"
                            ? "Public since " + when(p.confirmed_at!, zone)
                            : "Slot " + when(p.slot_at, zone)}
                          {p.slot_reason && " · " + p.slot_reason}
                        </div>
                        {p.status_reason && <div className="detail-small">{p.status_reason}</div>}
                        {p.first?.stats && (
                          <div className="detail-small figure">
                            {Object.entries(p.first.stats)
                              .slice(0, 3)
                              .map(([k, n]) => compact(n) + " " + k)
                              .join(" · ")}{" "}
                            at {p.first.checkpoint}
                          </div>
                        )}
                      </div>
                      {p.platform_url?.startsWith("https://") && (
                        <a
                          className="btn btn-sm"
                          href={p.platform_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open <ExternalLink aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            <Section
              title="Script"
              aside={script?.lines && <span className="faint">{script.lines.length} lines</span>}
            >
              {script?.lines?.length ? (
                <>
                  <ol className="script" role="list">
                    {script.lines.map((l) => (
                      <li key={l.id}>
                        <span className="script-beat">{l.beat}</span>
                        <p>{l.text}</p>
                        {l.claims?.map((c, i) => (
                          <a
                            key={i}
                            className="script-claim"
                            href={c.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Source: {new URL(c.sourceUrl).hostname}
                          </a>
                        ))}
                      </li>
                    ))}
                  </ol>
                  {!!script.sources?.length && (
                    <p className="faint detail-small">
                      Sources: {script.sources.map((s) => s.publisher).join(", ")}
                    </p>
                  )}
                </>
              ) : (
                <p className="detail-placeholder small">
                  No script yet. The writer adds one after the topic is approved.
                </p>
              )}
            </Section>

            <Section
              title="Scenes"
              aside={scenes?.scenes && <span className="faint">{scenes.scenes.length} scenes</span>}
            >
              {scenes?.scenes?.length ? (
                <ol className="scenes" role="list">
                  {scenes.scenes.map((s) => (
                    <li key={s.id}>
                      <span className="figure faint">{s.id}</span>
                      <span>{s.component.replaceAll("_", " ")}</span>
                      <span className="faint">{s.lineIds.join(", ")}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="detail-placeholder small">No scene plan yet.</p>
              )}
            </Section>

            <Section title="History">
              <ol className="history" role="list">
                {detail.events.map((e) => (
                  <li key={e.id}>
                    <span className="history-dot" aria-hidden="true" />
                    <div>
                      <b>{EVENT_WORDS[e.type] ?? e.type}</b>
                      <span className="faint">
                        {" "}
                        · {e.from_state ? stateWords(e.from_state) + " → " : ""}
                        {stateWords(e.to_state)}
                      </span>
                      <div className={cx("faint", "detail-small")}>
                        {when(e.at, zone)} · {e.actor}
                      </div>
                      {e.detail && <div className="detail-small">{e.detail}</div>}
                    </div>
                  </li>
                ))}
                {!detail.events.length && <EmptyState title="No history yet" />}
              </ol>
            </Section>
          </>
        )}
      </div>
    </aside>
  );
}
