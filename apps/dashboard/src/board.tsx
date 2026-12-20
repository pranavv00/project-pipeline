"use client";
import { useOptimistic, useRef, useState, useTransition } from "react";
import type { BoardCard } from "@studio/db";
import type { ActiveState } from "@studio/core";
import { decide } from "./actions";
import { age, stamp, words } from "./format";

type Card = BoardCard & {
  name: string;
  zone: string;
  /** The state an approval moves to, as decided by the shared operator helpers. */
  approve: ActiveState | null;
  syncing?: boolean;
};
const lanes = ["Ideas", "Being made", "Needs you", "Scheduled", "Posted today"] as const;
function lane(c: Card) {
  if (
    c.state === "needs_human" ||
    c.posts.some((p) => p.status === "held" || p.status === "failed")
  )
    return "Needs you";
  if (c.state === "candidate") return "Ideas";
  if (c.state === "scheduled") return "Scheduled";
  if (!["failed", "published", "measured"].includes(c.state)) return "Being made";
}
const stage: Record<ActiveState, string> = {
  candidate: "editor",
  approved: "writer",
  scripted: "scene planner",
  planned: "producer",
  rendered: "packager",
  packaged: "review",
  reviewed: "scheduler",
  scheduled: "publisher",
};
function label(c: Card, t: ActiveState) {
  if (t === "packaged" && c.hold_reason === "reviewer_unsure") return "Run the review again";
  if (t === c.approve) return c.held_from === "candidate" ? "Approve topic" : "Approve video";
  return (c.held_from === t ? "Retry " : "Return to ") + stage[t];
}
function Scores({ review: r }: { review: BoardCard["reviews"][number] }) {
  return (
    <section>
      <strong>
        Attempt {r.attempt} · {words(r.verdict)}
      </strong>{" "}
      {r.summary}
      <dl>
        {Object.entries(r.scores).map(([check, { score, reason }]) => (
          <div key={check}>
            <dt>{words(check)}</dt>
            <dd>
              <b className={score < 4 ? "warn" : ""}>{score}/5</b> {reason}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// https://react.dev/reference/react/useOptimistic
/** Move the card immediately, then reconcile with the server snapshot or restore it on refusal. */
export function Board({
  initial,
  now,
  queue = false,
  children,
}: {
  initial: Card[];
  now: Date;
  queue?: boolean;
  children?: React.ReactNode;
}) {
  const [cards, move] = useOptimistic(
    initial,
    (rows, change: { id: string; target: ActiveState | "reject" }) =>
      rows.flatMap((c) => {
        if (c.id !== change.id) return [c];
        if (change.target === "reject") return [];
        return [
          {
            ...c,
            state: change.target,
            syncing: true,
            targets: [],
            state_detail: null,
            hold_reason: null,
            activity: null,
            detail: null,
          },
        ];
      }),
  );
  const [pending, start] = useTransition();
  const [message, report] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  function act(c: Card, target: ActiveState | "reject", reason?: string) {
    report("Saving decision for " + c.topic + "…");
    status.current?.focus();
    start(async () => {
      move({ id: c.id, target });
      try {
        const result = await decide({
          id: c.id,
          revision: c.revision,
          packageId: c.package_id,
          target: target === c.approve ? "approve" : target,
          reason,
        });
        report(result.ok ? "Saved · " + c.topic : result.message);
      } catch {
        report("Connection lost. Decision not confirmed. Refresh before retrying.");
      }
    });
  }
  const waiting = cards.filter((c) => c.state === "needs_human");
  const posted = cards.filter((c) => c.posts.some((p) => p.today));
  const posts = posted.flatMap((c) => c.posts.filter((p) => p.today));
  const group = (name: string) =>
    name === "Posted today" ? posted : cards.filter((c) => lane(c) === name);
  function card(c: Card, copy = false) {
    const current = c.reviews.find((r) => r.package_artifact_id === c.package_id);
    const previous = c.reviews.filter((r) => r !== current);
    const targets = [...c.targets].reverse();
    const primary = c.approve && targets.includes(c.approve) ? c.approve : targets[0];
    const others = targets.filter((t) => t !== primary);
    const held = !copy && c.state === "needs_human" && !c.syncing;
    return (
      <article key={c.id} id={copy ? "posted-" + c.id : c.id}>
        <small>
          {c.name} · {age(c.updated_at, now)}
        </small>
        <h3>{c.topic}</h3>
        {c.thumbnail && <img alt="Video thumbnail" src={"/media/" + c.thumbnail} />}
        {c.source && (
          <small>
            {words(c.source)} {c.outlier_score != null && " · " + c.outlier_score.toFixed(1) + "×"}{" "}
            {c.velocity != null && " · " + Math.round(c.velocity) + " views/h"}
          </small>
        )}
        {c.hold_reason && <p className="warn">{words(c.hold_reason)}</p>}
        {(c.state_detail || c.state === "candidate") && (
          <p>{c.state_detail || c.verdict_reason || "Waiting for editorial decision"}</p>
        )}
        {lane(c) === "Being made" && (
          <p>
            {c.syncing ? "Saving…" : c.activity || words(c.state)} {c.detail}{" "}
            {c.activity && <small>· {age(c.progress_at, now)}</small>}
          </p>
        )}
        {c.freshness_deadline && !copy && (
          <small className={c.freshness_deadline < now ? "warn" : ""}>
            Fresh until {stamp(c.freshness_deadline, c.zone)}
          </small>
        )}
        {c.state === "scheduled" && (
          <small>{c.reviewed ? "Review on file" : "Check review evidence"}</small>
        )}
        {c.posts.map((p) => (
          <p
            key={p.platform}
            className={
              p.status === "confirmed" ? "ok" : ["failed", "held"].includes(p.status) ? "warn" : ""
            }
          >
            {p.platform} · {p.status} <br />
            {stamp(p.confirmed_at ?? p.slot_at, c.zone)} {p.status_reason}
            {p.platform_url?.startsWith("https://") && <a href={p.platform_url}> View post</a>}
          </p>
        ))}
        {c.render && (
          <details>
            <summary>Preview video</summary>
            <video controls preload="none" src={"/media/" + c.render} />
          </details>
        )}
        {queue && (
          <>
            {current ? (
              <Scores review={current} />
            ) : c.held_from === "candidate" ? (
              <p>Topic decision. The video is not made yet, so there is no review to read.</p>
            ) : (
              <p>No completed review for this package.</p>
            )}
            {!!previous.length && (
              <details>
                <summary>Other attempts ({previous.length})</summary>
                {previous.map((r) => (
                  <Scores key={r.attempt} review={r} />
                ))}
              </details>
            )}
          </>
        )}
        {held && !queue && current && (
          <details>
            <summary>Review · {words(current.verdict)}</summary>
            <Scores review={current} />
          </details>
        )}
        {held && (
          <div className="row">
            {primary ? (
              <button disabled={pending} className="primary" onClick={() => act(c, primary)}>
                {label(c, primary)}
              </button>
            ) : (
              <small>
                No release available for this hold. Reject it, or read the reason above.
              </small>
            )}
            <details>
              <summary>Reject…</summary>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = new FormData(e.currentTarget).get("reason");
                  if (typeof reason === "string" && reason.trim()) act(c, "reject", reason);
                }}
              >
                <input
                  name="reason"
                  required
                  aria-label={"Reason to reject " + c.topic}
                  placeholder="Why? Kept with the video"
                />
                <button disabled={pending} className="danger">
                  Reject
                </button>
              </form>
            </details>
            {!!others.length && (
              <details>
                <summary>Other actions</summary>
                {others.map((t) => (
                  <button key={t} disabled={pending} onClick={() => act(c, t)}>
                    {label(c, t)}
                  </button>
                ))}
              </details>
            )}
          </div>
        )}
        {!copy && c.state !== "needs_human" && lane(c) === "Needs you" && (
          <a href="/accounts">Check accounts</a>
        )}
      </article>
    );
  }
  return (
    <>
      {queue ? (
        <h2>Approval queue · {waiting.length}</h2>
      ) : (
        <p className="totals">
          {group("Ideas").length} ideas · {group("Needs you").length} need you ·{" "}
          {group("Being made").length} being made · {group("Scheduled").length} scheduled ·{" "}
          {posted.length} videos with {posts.length} confirmed platform posts today.
        </p>
      )}
      {children}
      <p tabIndex={-1} ref={status} role="status">
        {message}
      </p>
      {queue ? (
        <div className="queue">
          {waiting.map((c) => card(c))}
          {!waiting.length && "No decisions waiting."}
        </div>
      ) : (
        <div className="lanes">
          {lanes.map((name) => (
            <section key={name} className={name === "Needs you" ? "attention" : ""}>
              <h2>
                {name} <span>{group(name).length}</span>
              </h2>
              {group(name).map((c) => card(c, name === "Posted today" && lane(c) != null))}
              {!group(name).length && <small>Nothing here</small>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
