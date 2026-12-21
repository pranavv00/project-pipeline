import { DAY, HOUR, ManualClock, MINUTE, type VideoId } from "@studio/core";
import {
  ensureAccount,
  startResearchRun,
  finishResearchRun,
  getVideo,
  listBrandStyles,
  listVideos,
  saveArtifact,
  updateVideoEditorial,
  type Brand,
} from "@studio/db";
import { createRuntime, type Runtime } from "../runtime";
import { brandDay, createResearchActivities, startOfDay } from "../research/activities";
import { researchBrandDay } from "../research/orchestration";
import { decideVideo } from "../publishing/operator";
import { createProductionActivities } from "../production/activities";
import { runPipeline } from "../pipeline/local";
import { weeklyReport } from "../learning/report";
import { recordings, studioAgents } from "./recordings";
import { media } from "./media";

export interface WorldOptions {
  days?: number;
  render?: boolean;
  reset?: boolean;
  brainRoot?: string;
  progress?: (line: string) => void;
}

/** Simulate one channel pair from its first morning to the operator's present. */
export async function buildDesk(
  host: Pick<Runtime, "db" | "store" | "log">,
  brand: Brand,
  options: WorldOptions,
  now: Date,
) {
  const { db } = host;
  const clock = new ManualClock(now);
  const { titles, sources, readSource } = recordings(clock);
  const { agents, slate } = studioAgents(db, clock, titles, brand.slug);
  const rt = await createRuntime(
    {},
    { db, clock, sources, agents, store: host.store, log: host.log },
  );
  const { publisher } = rt;
  const fake = publisher.fake!;
  const index = [...brand.slug].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  publisher.stats = (account, id) => {
    const post = [...fake.youtube.posts, ...fake.instagram.posts].find(
      (p) => p.account === account && p.id === id,
    );
    if (!post) throw new Error("Unknown simulated post");
    const hours = (+clock.now() - +post.at) / HOUR;
    const n = Number(id.split("-")[1]);
    const seed = (n * 7919 + index * 127 + (id.startsWith("youtube") ? 3187 : 0)) % 27031;
    const views = Math.round(
      (1100 + seed + n * 275) *
        ((n + index) % 13 === 0 ? 14 : 1) *
        (hours >= 168 ? 1 : hours >= 72 ? 0.81 : 0.47),
    );
    return Promise.resolve({
      views,
      likes: Math.floor(views * (0.025 + (seed % 7) / 100)),
      comments: Math.floor(views / 483),
    });
  };
  const existingAccounts = new Set(
    (
      await db.query<{ id: string }>("SELECT id FROM accounts WHERE brand_id=$1", [brand.id])
    ).rows.map((a) => a.id),
  );
  const styles = await listBrandStyles(db, brand.id);
  const midnight = +startOfDay(now, brand);
  const original = (
    await db.query<{ profile: unknown }>("SELECT profile FROM brands WHERE id=$1", [brand.id])
  ).rows[0]!.profile;
  const open = new Set(
    (await listVideos(db, { brandId: brand.id, states: ["candidate"] })).map((v) => v.id),
  );
  const acts = createResearchActivities(rt);
  const todaysIdeas = new Set<VideoId>();
  let ruled = 0;
  for (let ago = options.days ?? 14; ago >= 0; ago--) {
    const today = ago === 0;
    slate.today = today;
    const start = midnight - ago * DAY;
    clock.set(new Date(start));
    const day = brandDay(clock.now(), brand);
    const existing = (
      await listVideos(db, { brandId: brand.id, createdSince: clock.now() })
    ).filter((v) => v.state !== "failed" && v.state !== "candidate").length;
    const count = today ? 6 : 2;
    // The scout tops up the open queue. Exclude the operator's unfinished work
    // and leave the last two new ideas for the next editorial meeting.
    const allowance = (max: number) =>
      db.query(
        "UPDATE brands SET profile=jsonb_set(profile,'{dailyTopics}', $2::jsonb) WHERE id=$1",
        [brand.id, JSON.stringify({ min: 2, max })],
      );
    await allowance(count + Math.ceil(open.size / 2));
    options.progress?.(brand.name + " · " + day);
    const { started } = await startResearchRun(db, brand.id, day, clock.now());
    const result = await researchBrandDay(
      {
        ...acts,
        async scout(input) {
          const report = await acts.scout(input);
          const shortlist = report.shortlist.filter((i) => !open.has(i.videoId));
          if (today) for (const idea of shortlist) todaysIdeas.add(idea.videoId);
          // Later operator decisions count against a backdated day's allowance.
          await allowance(count + existing);
          return { ...report, shortlist: today ? shortlist.slice(0, -2) : shortlist };
        },
      },
      { brandId: brand.id, day },
    );
    if (started) await finishResearchRun(db, brand.id, day, result, clock.now());
    ruled += result.ideas.length;
    const picks = result.ideas.filter(
      (i) => i.status === "approved" || i.status === "awaiting_operator",
    );
    if (picks.length < (today ? 5 : count))
      throw new Error(
        brand.slug +
          " " +
          day +
          " short slate " +
          JSON.stringify(result.stopped ?? result.ideas.map((i) => [i.topic, i.reason])),
      );
    for (const [i, idea] of picks.slice(0, today ? 5 : count).entries()) {
      const id = idea.videoId;
      const working = today && i === 3;
      const fail = today && i === 4;
      const future = today && (i === 1 || i === 2);
      const full = today && i === 0 && options.render !== false;

      // Reserve a morning edition even for an operator opening before the usual first slot.
      const firstSlot = Math.min(540, Math.max(1, Math.floor((+now - start) / MINUTE) - 18));
      const at = today && i > 0 ? +now : start;
      clock.set(new Date(at));
      const slots = brand.profile.postingSlots.slice();
      if (today && i === 0)
        for (const platform of ["youtube", "instagram"] as const)
          slots.push({
            platform,
            time: new Date(firstSlot * MINUTE).toISOString().slice(11, 16),
            days: [0, 1, 2, 3, 4, 5, 6],
          });
      await db.query(
        "UPDATE brands SET profile=jsonb_set(profile,'{postingSlots}',$2::jsonb) WHERE id=$1",
        [brand.id, JSON.stringify(slots)],
      );
      const style =
        styles.find((s) => s.spec.format === (i === 1 && !today ? "long" : "short")) ?? styles[0]!;
      await updateVideoEditorial(db, id, { styleId: style.id });
      if (idea.status === "awaiting_operator")
        await decideVideo(db, id, { type: "approve" }, clock.now());
      if (working) {
        const written = await createProductionActivities(rt).write({ videoId: id });
        if (!written.ok) throw new Error(written.detail);
        continue;
      }
      Object.assign(slate, {
        topic: idea.topic,
        sequence: 100 - ago * 2 + i,
        language: brand.language,
        fail,
      });
      if (full) options.progress?.("Rendering " + brand.name);
      const opts = media(rt, id, brand.slug, style.slug, full);
      const pipeline = () =>
        runPipeline(rt, id, {
          ...opts,
          review: { ...opts.review, readSource },
          brainRoot: options.brainRoot,
          wait: (next) => {
            if (future || next > +now) return Promise.resolve(false);
            clock.set(new Date(next));
            return Promise.resolve(true);
          },
        });
      let outcome = await pipeline();
      if ((await getVideo(db, id))?.holdReason === "awaiting_approval") {
        await decideVideo(db, id, { type: "approve" }, clock.now());
        outcome = await pipeline();
      }
      // Before the first confirmation timer can fire, preserve the actual
      // scheduled state instead of recording a future confirmation.
      if (today && i === 0 && +now - start < 18 * MINUTE && outcome.state === "scheduled") continue;
      if (
        !(fail
          ? outcome.state === "needs_human"
          : future
            ? outcome.state === "scheduled"
            : ["published", "measured"].includes(outcome.state))
      )
        throw new Error(brand.slug + " " + idea.topic + " " + JSON.stringify(outcome));
    }
  }
  await db.query("UPDATE brands SET profile=$2::jsonb WHERE id=$1", [
    brand.id,
    JSON.stringify(original),
  ]);
  clock.set(now);
  // Early board cards use the desk still, separate from the packager's numbered covers.
  for (const videoId of todaysIdeas) {
    const video = await getVideo(db, videoId);
    if (
      video?.state !== "candidate" &&
      video?.state !== "scripted" &&
      video?.holdReason !== "sensitive_topic"
    )
      continue;
    await saveArtifact(db, {
      videoId,
      kind: "thumbnail",
      variant: "preview",
      storageKey: "simulated/" + brand.slug + "/still.png",
      meta: { simulated: true },
      createdBy: "demo-world",
      idempotencyKey: "simulated-preview",
    });
  }
  for (const platform of ["youtube", "instagram"] as const) {
    const account = await ensureAccount(db, brand.id, platform, "dry_run");
    if (existingAccounts.has(account.id)) continue;
    await db.query("UPDATE accounts SET handle=$1,external_id=$2 WHERE id=$3", [
      "@simulated_" + brand.slug,
      "simulated-" + platform + "-" + brand.slug,
      account.id,
    ]);
    if (brand.slug === "orbit" && platform === "instagram")
      fake.instagram.report.permissions = false;
    fake[platform].report.remaining = platform === "youtube" ? 9800 - (index % 401) : 48;
    fake[platform].report.ageDays = 10 + (index % 29);
    await publisher.checkHealth(account.id);
  }
  // Keep the as-of time at now so confirmed posts include the whole prior week.
  // https://www.postgresql.org/docs/current/functions-formatting.html
  const previous = await db.query<{ week: string }>(
    `SELECT to_char($1::date - 7, 'IYYY-"W"IW') AS week`,
    [brandDay(now, brand)],
  );
  await weeklyReport(rt, brand.slug, previous.rows[0]!.week, options.brainRoot);
  await weeklyReport(rt, brand.slug, undefined, options.brainRoot);
  return ruled;
}
