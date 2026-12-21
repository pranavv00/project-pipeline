import { createHash } from "node:crypto";
import {
  AgentOutputError,
  OverBudgetError,
  decideTopics,
  notesForRole,
  rateFit,
  runScout,
  FormatCard,
  watchVideo,
  writeFormatBrief,
  type RateFit,
  type ShortlistEntry,
} from "@studio/agents";
import {
  EditorDecision,
  FormatBrief,
  HOUR,
  detectSensitive,
  type BrandId,
  type CandidateId,
  type VideoId,
} from "@studio/core";
import {
  REPEAT_DISTANCE,
  applyVideoEvent,
  createVideo,
  getBrand,
  getLatestArtifact,
  getVideo,
  getVideoPosition,
  listBrandStyles,
  listCandidates,
  listVideos,
  nearestTopics,
  queueTransaction,
  raiseAlert,
  saveArtifact,
  setCandidateVerdict,
  setVideoProgress,
  tryLockTopic,
  topicLockKey,
  updateVideoEditorial,
  type Brand,
} from "@studio/db";
import type { Runtime } from "../runtime";
import type {
  AgentStop,
  Idea,
  IdeaOutcome,
  IdeaStatus,
  ResearchActivities,
  ResearchInput,
} from "./types";

/** How far back the editor looks for topics the brand has already covered. */
const TOPIC_MEMORY_DAYS = 30;

/**
 * The real research activities. Each one can be run again after a crash or a
 * retry and end in the same place: rows are upserted, artifacts and state
 * events carry idempotency keys, and nothing is created twice.
 */
export function createResearchActivities(rt: Runtime): ResearchActivities {
  const { db, agents, clock, log } = rt;

  async function brandOf(brandId: BrandId): Promise<Brand> {
    const brand = await getBrand(db, brandId);
    if (!brand) throw new Error(`brand ${brandId} does not exist`);
    return brand;
  }

  /** An agent error that a retry will not fix, as a value the orchestration can branch on. */
  function stopOf(err: unknown): { ok: false; stop: AgentStop; detail: string } | undefined {
    if (err instanceof OverBudgetError)
      return { ok: false, stop: "over_budget", detail: err.message };
    if (err instanceof AgentOutputError) {
      return { ok: false, stop: "invalid_output", detail: err.message };
    }
    return undefined;
  }

  async function videoOfCandidate(candidateId: CandidateId): Promise<VideoId> {
    const { rows } = await db.query<{ id: VideoId }>(
      "SELECT id FROM videos WHERE candidate_id = $1",
      [candidateId],
    );
    if (!rows[0]) throw new Error(`candidate ${candidateId} has no video`);
    return rows[0].id;
  }

  /** Ends an idea, unless a retry already did. */
  async function endIdea(videoId: VideoId, key: string, actor: string, reason: string) {
    const position = await getVideoPosition(db, videoId);
    if (position.state === "failed") return;
    await applyVideoEvent(
      db,
      videoId,
      { type: "rejected" },
      { actor, detail: reason, idempotencyKey: key, at: clock.now() },
    );
  }

  return {
    async scout(input: ResearchInput) {
      const brand = await brandOf(input.brandId);
      if (brand.paused) {
        log.info("research skipped: the brand is paused", { brand: brand.slug });
        return { sources: [], shortlist: [], repeatsDropped: 0 };
      }

      const rate = rateFit(agents, { notes: await notesForRole("scout", brand.slug) });
      // Fit is one signal of four. If the agent is out of budget or keeps
      // answering badly, the scout still ranks on the other three.
      const safeRate: RateFit = async (b, candidates) => {
        try {
          // The fit role makes one call per item. Reserve the daily agent budget for the strongest signals.
          const weight = (c: (typeof candidates)[number]) =>
            c.item.stats.views ?? c.item.stats.points ?? c.item.stats.likes ?? 0;
          const pool =
            candidates.length <= 80
              ? candidates
              : candidates.toSorted((a, b) => weight(b) - weight(a)).slice(0, 80);
          return await rate(b, pool);
        } catch (err) {
          const stop = stopOf(err);
          if (!stop) throw err;
          log.warn("fit ratings unavailable, ranking without them", { reason: stop.stop });
          return [];
        }
      };

      const report = await runScout(
        {
          db,
          sources: rt.sources,
          embedder: rt.embedder,
          clock,
          log,
          rateFit: safeRate,
          watch:
            agents.mode === "live"
              ? (url) => watchVideo(agents, brand.id, url, { model: rt.whisperModel })
              : undefined,
        },
        brand,
      );

      // Twice the daily maximum gives the editor real choices without briefing
      // everything. Ideas already open count toward it, so if this activity is
      // retried after opening some, it tops up to the same size and never
      // moves on to a second batch.
      const wanted = brand.profile.dailyTopics.max * 2;
      const alreadyOpen = await listVideos(db, { brandId: brand.id, states: ["candidate"] });
      // Own cleared clips inform other topics without pitching our own published work back to the writer.
      const picked = report.ranked
        .filter(
          ({ item }) =>
            item.source !== "instagram" ||
            !brand.profile.sources.watchMediaIds?.includes(item.sourceItemId),
        )
        .slice(0, Math.max(0, wanted - alreadyOpen.length));
      const at = clock.now();
      for (const [index, candidate] of picked.entries()) {
        await createVideo(
          db,
          { brandId: brand.id, candidateId: candidate.candidateId, topic: candidate.item.title },
          { actor: "scout", at },
        );
        await setCandidateVerdict(
          db,
          candidate.candidateId,
          "shortlisted",
          `Ranked ${index + 1} of ${report.ranked.length} with a score of ${candidate.scores.total}`,
          "shortlist",
          at,
        );
      }

      // The shortlist is every idea still waiting for a ruling: the ones just
      // opened, plus any left over from a run that stopped before the editor.
      const candidates = new Map(
        (await listCandidates(db, brand.id)).map((c) => [c.candidateId, c]),
      );
      const shortlist: Idea[] = [];
      for (const video of await listVideos(db, { brandId: brand.id, states: ["candidate"] })) {
        const candidate = video.candidateId ? candidates.get(video.candidateId) : undefined;
        if (!candidate?.scores) continue;
        shortlist.push({
          videoId: video.id,
          candidateId: candidate.candidateId,
          title: candidate.item.title,
          url: candidate.item.url,
          source: candidate.item.source,
          scores: candidate.scores,
        });
      }
      // Ties are broken by the source item, never by a random id, so the same
      // inputs always give the editor the same slate in the same order.
      const itemKey = (idea: Idea) => {
        const item = candidates.get(idea.candidateId)!.item;
        return `${item.source}:${item.sourceItemId}`;
      };
      shortlist.sort(
        (a, b) => b.scores.total - a.scores.total || itemKey(a).localeCompare(itemKey(b)),
      );
      return {
        sources: report.sources.map((s) => ({
          source: s.source,
          tier: s.tier,
          origin: s.origin,
          lastSuccessAt: s.lastSuccessAt,
          watched: s.watched,
          duplicateItems: s.duplicateItems,
          status: s.status,
          itemsRead: s.itemsRead,
          newItems: s.newItems,
          refreshedItems: s.refreshedItems,
          ...(s.error ? { error: s.error } : {}),
        })),
        shortlist,
        repeatsDropped: report.repeatsDropped + report.duplicatesFolded,
      };
    },

    async writeBrief({ brandId, videoId }) {
      if (await getLatestArtifact(db, videoId, "brief")) return { ok: true };
      const brand = await brandOf(brandId);
      const video = await getVideo(db, videoId);
      const candidate = (await listCandidates(db, brandId)).find(
        (c) => c.candidateId === video?.candidateId,
      );
      if (!video || !candidate) throw new Error(`video ${videoId} has no candidate to brief`);

      const styles = await listBrandStyles(db, brandId);
      await setVideoProgress(db, {
        videoId,
        stage: "analyst",
        activity: "Working out why the source did well",
        at: clock.now(),
      });
      let brief: FormatBrief;
      try {
        const row = (
          await db.query<{ card: unknown; ref: string }>(
            `SELECT card.key AS ref,card.value AS card
             FROM scout_polls p CROSS JOIN LATERAL jsonb_each(p.format_cards) card
             JOIN candidates c ON c.id=card.key::uuid AND c.brand_id=p.brand_id
             WHERE p.brand_id=$1 AND p.day=$3
             ORDER BY (card.key=$2::text) DESC,c.outlier_score DESC NULLS LAST,p.id DESC,card.key LIMIT 1`,
            [brandId, candidate.candidateId, brandDay(clock.now(), brand)],
          )
        ).rows[0];
        const card = row ? FormatCard.parse(row.card) : undefined;
        brief = await writeFormatBrief(agents, {
          brand,
          styles,
          item: card
            ? {
                ...candidate.item,
                summary: [
                  candidate.item.summary,
                  "Optional structural reference " + row!.ref + " " + JSON.stringify(card),
                ]
                  .filter(Boolean)
                  .join("\n"),
              }
            : candidate.item,
          scope: { brandId, videoId },
          notes: await notesForRole("analyst", brand.slug),
        });
      } catch (err) {
        const stop = stopOf(err);
        if (stop) return stop;
        throw err;
      }
      await saveArtifact(db, {
        videoId,
        kind: "brief",
        content: brief,
        createdBy: "analyst",
        idempotencyKey: "brief:1",
      });
      const style = styles.find((s) => s.slug === brief.styleSlug);
      if (style) await updateVideoEditorial(db, videoId, { styleId: style.id });
      return { ok: true };
    },

    async decideTopics({ brandId, day, videoIds }) {
      const brand = await brandOf(brandId);
      // One key per slate and day, so a retry finds the ruling and another slate gets its own.
      const slate = createHash("sha256").update(videoIds.toSorted().join()).digest("hex");
      const idempotencyKey = `ruling:${day}:${slate}`;
      const ruled = await db.query<{ content: unknown }>(
        "SELECT content FROM artifacts WHERE video_id=ANY($1::uuid[]) AND idempotency_key=$2",
        [videoIds, idempotencyKey],
      );
      if (videoIds.length && ruled.rows.length === videoIds.length)
        return {
          ok: true,
          decisions: ruled.rows.flatMap((r) => EditorDecision.array().parse(r.content)),
        };
      const candidates = new Map(
        (await listCandidates(db, brandId)).map((c) => [c.candidateId, c]),
      );

      const shortlist: ShortlistEntry[] = [];
      for (const videoId of videoIds) {
        const video = await getVideo(db, videoId);
        const candidate = video?.candidateId ? candidates.get(video.candidateId) : undefined;
        const brief = await getLatestArtifact(db, videoId, "brief");
        if (!candidate?.scores || !brief) continue;
        shortlist.push({
          candidateId: candidate.candidateId,
          item: candidate.item,
          scores: candidate.scores,
          brief: FormatBrief.parse(brief.content),
        });
      }

      const since = new Date(clock.now().getTime() - TOPIC_MEMORY_DAYS * 24 * HOUR);
      const past = await listVideos(db, { brandId, createdSince: since });
      const settled = past.filter((v) => v.state !== "candidate" && v.state !== "failed");
      const today = settled.filter((v) => v.createdAt >= startOfDay(clock.now(), brand));
      const lessons = await db.query<{ statement: string }>(
        "SELECT statement FROM lessons WHERE brand_id = $1 AND status = 'active' ORDER BY created_at",
        [brandId],
      );

      try {
        const decisions = await decideTopics(agents, {
          brand,
          shortlist,
          recentTopics: settled.map((v) => v.topic),
          lessons: lessons.rows.map((l) => l.statement),
          approvedToday: today.length,
          scope: { brandId },
          notes: await notesForRole("editor_in_chief", brand.slug),
        });
        await queueTransaction(db, async (tx) => {
          for (const videoId of videoIds) {
            const video = await getVideo(tx, videoId);
            await saveArtifact(tx, {
              videoId,
              kind: "ruling",
              content: decisions.filter((d) => d.candidateId === video?.candidateId),
              createdBy: "editor_in_chief",
              idempotencyKey,
            });
          }
        });
        return { ok: true, decisions };
      } catch (err) {
        const stop = stopOf(err);
        if (stop) return stop;
        throw err;
      }
    },

    async admitIdea({ brandId, decision }) {
      const brand = await brandOf(brandId);
      const videoId = await videoOfCandidate(decision.candidateId);
      const at = clock.now();
      const outcome = (status: IdeaStatus, topic: string, reason: string, angle?: string) =>
        ({
          videoId,
          candidateId: decision.candidateId,
          status,
          topic,
          reason,
          angle,
        }) satisfies IdeaOutcome;

      const reject = async (topic: string, reason: string) => {
        await endIdea(videoId, "admit:reject", "editor_in_chief", reason);
        await setCandidateVerdict(
          db,
          decision.candidateId,
          "rejected",
          reason,
          "editor_in_chief",
          at,
        );
        return outcome("rejected", topic, reason);
      };

      const video = await getVideo(db, videoId);
      if (!video) throw new Error(`video ${videoId} does not exist`);
      if (decision.verdict === "reject") return reject(video.topic, decision.reason);

      const approved = approvedDetails(decision);
      // The topic alone, as the scout embeds titles alone. An angle is our framing,
      // and two different stories framed the same way are still different stories.
      const [embedding] = await rt.embedder.embed([approved.topic]);
      if (!embedding) throw new Error("the embedder returned nothing");

      // The same story can reach the shortlist twice under different wording.
      // Whichever is admitted first is in the brand's memory by now.
      const near = (await nearestTopics(db, brandId, embedding, 3)).find((n) => n.id !== videoId);
      if (near && near.distance <= REPEAT_DISTANCE) {
        return reject(approved.topic, `We already have this topic: "${near.topic}".`);
      }

      const lock = await tryLockTopic(db, {
        brandId,
        topic: approved.topic,
        embedding,
        now: at,
        expiresAt: new Date(at.getTime() + approved.freshnessHours * HOUR),
        videoId,
      });
      // A retry of this activity finds its own lock; that is not a refusal.
      const ours =
        !lock.acquired &&
        lock.holder.sameBrand &&
        lock.holder.topicKey === topicLockKey(approved.topic);
      if (!lock.acquired && !ours) {
        return reject(
          approved.topic,
          lock.holder.sameBrand
            ? "We already hold this topic for another video."
            : "Another of our brands has already taken this topic.",
        );
      }

      const candidate = (await listCandidates(db, brandId)).find(
        (c) => c.candidateId === decision.candidateId,
      );
      // The keyword floor can add a flag the editor missed. Nothing can remove one.
      const sensitive =
        approved.sensitive ||
        detectSensitive(
          approved.topic,
          approved.angle,
          candidate?.item.title,
          candidate?.item.summary,
        ).length > 0;

      await updateVideoEditorial(db, videoId, {
        topic: approved.topic,
        angle: approved.angle,
        sensitive,
        priority: approved.breaking ? 1 : 0,
        freshnessDeadline: new Date(at.getTime() + approved.freshnessHours * HOUR),
        topicEmbedding: embedding,
      });
      await setCandidateVerdict(
        db,
        decision.candidateId,
        "approved",
        approved.reason,
        "editor_in_chief",
        at,
      );

      const position = await getVideoPosition(db, videoId);
      if (position.state === "candidate") {
        if (sensitive) {
          await applyVideoEvent(
            db,
            videoId,
            { type: "escalated", reason: "sensitive_topic" },
            {
              actor: "editor_in_chief",
              detail: `Sensitive topic, so it needs you. ${approved.reason}`,
              idempotencyKey: "admit:hold",
              at,
            },
          );
        } else if (brand.autonomyMode === "approve_all") {
          await applyVideoEvent(
            db,
            videoId,
            { type: "escalated", reason: "awaiting_approval" },
            { actor: "editor_in_chief", detail: approved.reason, idempotencyKey: "admit:hold", at },
          );
        } else {
          await applyVideoEvent(
            db,
            videoId,
            { type: "topic_approved" },
            {
              actor: "editor_in_chief",
              detail: approved.reason,
              idempotencyKey: "admit:approve",
              at,
            },
          );
        }
      }

      const status: IdeaStatus = sensitive
        ? "held_sensitive"
        : brand.autonomyMode === "approve_all"
          ? "awaiting_operator"
          : "approved";
      return outcome(status, approved.topic, approved.reason, approved.angle);
    },

    async dropIdea({ videoId, reason }) {
      await endIdea(videoId, "research:drop", "analyst", reason);
      const video = await getVideo(db, videoId);
      if (video?.candidateId) {
        await setCandidateVerdict(
          db,
          video.candidateId,
          "rejected",
          reason,
          "analyst",
          clock.now(),
        );
      }
    },

    async alertResearchStopped({ brandId, day, stage, detail }) {
      const brand = await brandOf(brandId);
      await raiseAlert(db, {
        level: "warning",
        kind: "research_stopped",
        message: `Research for ${brand.name} stopped at the ${stage.replaceAll("_", " ")}: ${detail}`,
        brandId,
        payload: { day, stage },
        dedupeKey: `research_stopped:${brandId}:${day}:${stage}`,
        at: clock.now(),
      });
    },
  };
}

type Approval = Extract<EditorDecision, { verdict: "approve" }>;
const approvedDetails = (decision: Approval): Approval => decision;

/** Midnight at the start of `now`'s calendar day in the brand's timezone. */
export function startOfDay(now: Date, brand: Pick<Brand, "profile">): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: brand.profile.timezone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const sinceMidnightMs = ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000;
  return new Date(now.getTime() - sinceMidnightMs - now.getMilliseconds());
}

/** The calendar day of `now` in the brand's timezone, as YYYY-MM-DD. */
export function brandDay(now: Date, brand: Pick<Brand, "profile">): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: brand.profile.timezone }).format(now);
}
