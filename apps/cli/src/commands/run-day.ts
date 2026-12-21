import { ManualClock, redact, type HoldReason } from "@studio/core";
import { stopDiagnostics, explainFailure } from "./review";
import {
  getBrandBySlug,
  raiseAlert,
  getLatestArtifact,
  getVideo,
  listPublications,
} from "@studio/db";
import {
  brandDay,
  checkStorage,
  failure,
  createRuntime,
  decideVideo,
  operatorActions,
  runPipeline,
  runResearch,
} from "@studio/workflows";
import type { PipelineOptions } from "@studio/workflows";
import type { Command, CommandContext } from "../command";

/** Holds that mean a step broke. Every other hold is a decision waiting for the operator. */
const BROKEN: ReadonlySet<HoldReason> = new Set([
  "stage_failed",
  "reviewer_unavailable",
  "budget_exceeded",
  "publish_unconfirmed",
]);

export const runDayCommand: Command = {
  name: "run-day",
  summary: "Run research, production and review through measured dry-run posts.",
  usage: "run-day --brand <slug> [--day YYYY-MM-DD] [--approve-held] [--limit N]",
  options: {
    brand: { type: "string" },
    day: { type: "string" },
    "approve-held": { type: "boolean" },
    limit: { type: "string" },
  },
  run: runDay,
};

/** Run a dry day with injectable offline media for command tests. */
export async function runDay(
  { values, rt, out, fail }: CommandContext,
  options: PipelineOptions = {},
) {
  if (rt.config.publishMode !== "dry_run") return fail("run-day refuses PUBLISH_MODE=live");
  if (typeof values.brand !== "string") return fail("run-day needs --brand <slug>");
  const day = typeof values.day === "string" ? values.day : undefined;
  if (
    day !== undefined &&
    (!/^\d{4}-\d\d-\d\d$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day)
  )
    return fail("Supply a valid --day YYYY-MM-DD");
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    return fail("--limit must be a positive integer");
  const brand = await getBrandBySlug(rt.db, values.brand);
  if (!brand) return fail("Unknown brand " + values.brand);
  const date = day ?? brandDay(rt.clock.now(), brand);
  const alert = async (message: string) => {
    const incident = {
      brandId: brand.id,
      level: "critical" as const,
      kind: "service_unreachable",
      message: date + " — " + String(redact(message)),
      dedupeKey: "service_unreachable:" + brand.id + ":" + date,
      at: rt.clock.now(),
    };
    try {
      await raiseAlert(rt.db, incident);
    } catch (error) {
      // A database outage must not replace the original failure with an alert write error.
      rt.log.error("Could not persist service alert", {
        ...incident,
        error: failure(error).detail,
      });
    }
  };
  try {
    await checkStorage(rt);
  } catch (error) {
    const problem = failure(error);
    if (problem.service) await alert(problem.detail);
    if (values.verbose && problem.stack) out(problem.stack);
    return fail(problem.detail);
  }
  const research = await runResearch(rt, { brandSlug: values.brand, day });
  out(
    `DRY RUN  ${values.brand}  ${research.day}  research ${research.alreadyRan ? "already ran" : "complete"}`,
  );
  if (research.stopped) out(research.stopped.stage + " — " + research.stopped.detail);
  const { db } = rt;
  const rows = [["video", "title", "final state", "youtube", "instagram", "stopped"]];
  let changed = !research.alreadyRan;
  let errors = false;
  const failures: string[] = [];
  for (const idea of research.ideas.filter((i) => i.status !== "rejected").slice(0, limit)) {
    const id = idea.videoId;
    const line = (s: string) => out(id + "  " + s);
    const checkpoints = new Set<string>();
    line("research " + idea.status);
    // Each topic starts on the research clock. Advancing a peer by a week
    // must never expire this topic or change the selected research day.
    const clock = new ManualClock(rt.clock.now());
    const local = await createRuntime(
      {},
      {
        clock,
        db,
        config: rt.config,
        log: rt.log,
        agents: rt.agents,
        store: rt.store,
        sources: rt.sources,
        embedder: rt.embedder,
      },
    );
    let stopped: string;
    let threw = false;
    let stage: string | undefined;
    try {
      for (;;) {
        const result = await runPipeline(local, id, {
          ...options,
          wait: (at) => {
            clock.set(new Date(at));
            return Promise.resolve(true);
          },
          onStage: (name) => {
            stage = name;
            changed = true;
            if (stage.startsWith("learning")) {
              if (checkpoints.has(stage)) return;
              checkpoints.add(stage);
            }
            line(stage);
          },
        });
        stopped = result.stoppedAt ? result.stoppedAt + " — " + result.reason : "";
        const video = await getVideo(db, id);
        if (video?.state !== "needs_human" || video.holdReason !== "awaiting_approval") break;
        const target = (await operatorActions(db, id)).approve;
        if (!target) break;
        if (!values["approve-held"]) {
          line("pnpm studio approve " + id);
          break;
        }
        await decideVideo(db, id, { type: "approve" }, clock.now());
        changed = true;
        line("operator sign-off recorded — " + target);
      }
    } catch (error) {
      errors = true;
      threw = true;
      const problem = failure(error, stage ? stage + " failed after retries." : "Pipeline failed.");
      stopped = problem.detail;
      if (values.verbose && problem.stack) out(problem.stack);
      if (problem.service) {
        // Publishing has already alerted before rethrowing.
        if (stage !== "publishing") await alert(stopped);
        return fail(id + " — " + stopped);
      }
    }
    const video = (await getVideo(db, id))!;
    // A video held for the operator to decide is the gate working, not a failure.
    if (
      video.state === "failed" ||
      (video.state === "needs_human" && BROKEN.has(video.holdReason ?? "stage_failed"))
    )
      failures.push(
        `${id}  ${idea.topic}  ${video.state}${video.holdReason ? " / " + video.holdReason : ""} — ${(stopped || video.stateDetail || "").replace(/\s+/g, " ")}`,
      );
    else if (threw) failures.push(`${id}  ${idea.topic}  error — ${stopped}`);
    if (video.state === "needs_human" || video.state === "failed") {
      if (values.verbose) await explainFailure(rt, id, out);
      if (stage && (await stopDiagnostics(rt, id))?.service) {
        await alert(stopped);
        return fail(id + " — " + stopped);
      }
    }
    const pkg = (await getLatestArtifact(db, id, "package"))?.content as
      { title?: string } | undefined;
    const posts = await listPublications(db, id);
    const status = (platform: string) => {
      const p = posts.find((p) => p.platform === platform);
      return p ? [p.status, p.status_reason].filter(Boolean).join(" ") : "—";
    };
    rows.push([
      id,
      pkg?.title ?? idea.topic,
      video.state,
      status("youtube"),
      status("instagram"),
      stopped.replace(/\s+/g, " ") || "—",
    ]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  for (const row of rows)
    out(
      row
        .map((cell, i) => cell.padEnd(widths[i]!))
        .join("  ")
        .trimEnd(),
    );
  if (!changed && !errors) out("Nothing changed.");
  if (failures.length) {
    out("");
    out(`Stopped on a failure: ${failures.length}`);
    for (const failure of failures) out("  " + failure);
  }
  return errors || failures.length ? 1 : 0;
}
