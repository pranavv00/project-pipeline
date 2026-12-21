import { getVideo } from "@studio/db";
import { VideoId, redact } from "@studio/core";
import {
  checkStorage,
  failure,
  packagedByFallback,
  reviewDemo,
  runReview,
  type ReviewResult,
  type Runtime,
} from "@studio/workflows";
import type { Command } from "../command";

function report(r: ReviewResult) {
  const verdict = r.to
    ? "BLOCKED — sent back to " + r.to
    : r.hold
      ? "HELD — " + r.hold
      : r.state === "reviewed"
        ? "PASS"
        : "No review";
  return verdict + " (" + r.state + ") — " + r.detail;
}

export const FALLBACK_NOTE =
  "Package built by the offline fallback from the script: no packager answered for it.";

/** Read only the current event so a released video never shows an old stack. */
export async function stopDiagnostics(rt: Runtime, id: VideoId) {
  const { rows } = await rt.db.query<{ stack: string | null; service: string | null }>(
    "SELECT event->>'stack' AS stack, event->>'service' AS service FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
    [id],
  );
  return rows[0];
}

/** Show the underlying trace and any failed agent attempts. */
export async function explainFailure(rt: Runtime, videoId: VideoId, out: (text: string) => void) {
  const { rows } = await rt.db.query<{
    role: string;
    attempt: number;
    status: string;
    error: string | null;
  }>(
    `SELECT role, attempt, status, error FROM agent_runs
     WHERE video_id=$1 AND status <> 'ok' ORDER BY started_at DESC, id DESC LIMIT 5`,
    [videoId],
  );
  const trace = (await stopDiagnostics(rt, videoId))?.stack;
  if (trace) out(String(redact(trace)));
  if (!rows.length && !trace) out("No failed agent runs recorded for " + videoId + ".");
  for (const run of rows.reverse())
    out(
      `  ${run.role} attempt ${run.attempt} ${run.status}: ${String(redact(run.error ?? "no message"))}`,
    );
}

export const reviewCommand: Command = {
  name: "review",
  usage: "review --video <id>",
  summary: "Package and independently review a rendered video.",
  options: { video: { type: "string" } },
  async run({ values, rt, out, fail }) {
    const id = VideoId.safeParse(values.video);
    if (!id.success) return fail("review needs --video <id> with a valid video UUID");
    if ((await getVideo(rt.db, id.data))?.state === "rendered") {
      try {
        await checkStorage(rt);
      } catch (error) {
        const problem = failure(error);
        if (values.verbose && problem.stack) out(problem.stack);
        return fail(problem.detail);
      }
    }
    const result = await runReview(rt, id.data);
    out(report(result));
    if (await packagedByFallback(rt.db, id.data)) out(FALLBACK_NOTE);
    const ok = result.state === "reviewed";
    if (!ok && values.verbose) await explainFailure(rt, id.data, out);
    return ok ? 0 : 1;
  },
};

export const reviewDemoCommand: Command = {
  name: "review-demo",
  usage: "review-demo",
  summary: "Block a planted pricing error and review the correction offline.",
  async run({ rt, out }) {
    const { blocked, fixed } = await reviewDemo(rt.clock);
    out("Planted 90% instead of 50% — " + report(blocked));
    out("Restored 50% — " + report(fixed));
    return 0;
  },
};
