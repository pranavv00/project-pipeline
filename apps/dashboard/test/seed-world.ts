// A full board for looking at the console: six brands, every lane and slot status, held videos
// for each hold reason, a split outcome, research polls and a publisher heartbeat. Everything is
// written through the same database functions the pipeline uses; video states move only through
// the state writer. Times are relative to now, so a board seeded at any hour looks like a day.
//
//   DATABASE_URL= node --import tsx apps/dashboard/test/seed-world.ts [--dir .studio/pglite]
//
// It reuses rendered frames and videos already in the database (from `pnpm studio run-day`) as
// thumbnails and previews when it finds them. Run it once; a second run changes nothing.
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BrandId,
  BrandProfile,
  REVIEW_CHECKS,
  type Platform,
  type ReviewScores,
  type VideoId,
} from "@studio/core";
import {
  applyVideoEvent,
  createVideo,
  DEMO_BRAND_ID,
  ensureAccount,
  EXPLAINER_STYLE_ID,
  migrate,
  NEWS_STYLE_ID,
  openEmbedded,
  publisherHeartbeat,
  recordScoutPoll,
  saveArtifact,
  saveReview,
  seedDemo,
  setPublishingPaused,
  setVideoProgress,
  upsertCandidate,
  type Db,
} from "@studio/db";
import { createVideoAt } from "@studio/db/testing";

const MIN = 60_000;
const HOUR = 60 * MIN;

interface BrandSeed {
  id: BrandId;
  slug: string;
  name: string;
  language: "en" | "hi" | "hinglish";
  niche: string;
  /** Slot times as minutes from now; turned into wall times in the brand's zone. */
  youtube: number[];
  instagram: number[];
}

const id = (n: number) => BrandId.parse(`d3300000-0000-4000-8000-0000000000b${n}`);
const brandIds: Record<string, BrandId> = {
  founders: id(2),
  paisa: id(3),
  khel: id(4),
  science: id(5),
  kisan: id(6),
};

const brands: BrandSeed[] = [
  {
    id: brandIds.founders!,
    slug: "desi-founders",
    name: "Desi Founders",
    language: "en",
    niche: "Indian founder stories with one number that surprises",
    youtube: [-150, 150],
    instagram: [-70, 300],
  },
  {
    id: brandIds.paisa!,
    slug: "paisa-simplified",
    name: "Paisa Simplified",
    language: "hinglish",
    niche: "Personal finance news explained in Hinglish, never advice",
    youtube: [210],
    instagram: [-30, 420],
  },
  {
    id: brandIds.khel!,
    slug: "khel-abhi",
    name: "Khel Abhi",
    language: "hi",
    niche: "Cricket and kabaddi news in Hindi",
    youtube: [-200, 330],
    instagram: [90],
  },
  {
    id: brandIds.science!,
    slug: "science-in-60",
    name: "Science in 60",
    language: "en",
    niche: "One space or science result a day, in a minute",
    youtube: [270],
    instagram: [-110, 480],
  },
  {
    id: brandIds.kisan!,
    slug: "kisan-weekly",
    name: "Kisan Weekly",
    language: "hi",
    niche: "Farming prices and schemes for growers in Hindi",
    youtube: [360],
    instagram: [600],
  },
];

/** Wall time HH:MM in Asia/Kolkata for a moment, rounded down to the half hour. */
function wall(at: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const h = parts.find((p) => p.type === "hour")!.value;
  const m = Number(parts.find((p) => p.type === "minute")!.value);
  return `${h}:${m < 30 ? "00" : "30"}`;
}
/** The instant of today's slot at a wall time, in Asia/Kolkata (UTC+5:30, no DST). */
function slotAt(now: Date, time: string, dayOffset = 0) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  const at = new Date(`${day}T${time}:00+05:30`);
  return new Date(+at + dayOffset * 24 * HOUR);
}

function scores(overrides: Partial<Record<(typeof REVIEW_CHECKS)[number], [number, string]>> = {}) {
  const reasons: Record<string, string> = {
    facts: "Every figure matches its cited source.",
    originality: "Own script and visuals; the reference only shaped the structure.",
    policy: "Nothing against platform policy.",
    brand_fit: "Fits the brand's tone and niche.",
    quality: "Captions in the safe area; audio at -14 LUFS.",
    sameness: "Different hook and layout from the last ten videos.",
  };
  return Object.fromEntries(
    REVIEW_CHECKS.map((c) => {
      const o = overrides[c];
      return [c, { score: o?.[0] ?? 5, reason: o?.[1] ?? reasons[c] }];
    }),
  ) as ReviewScores;
}

function script(title: string, lines: string[], source: string) {
  return {
    language: "en",
    styleSlug: "news-in-24-hours",
    workingTitle: title,
    lines: lines.map((text, i) => ({
      id: "L" + (i + 1),
      beat: i === 0 ? "hook" : i === lines.length - 1 ? "sign-off" : "rundown",
      text,
      claims: i === 1 ? [{ text, sourceUrl: source }] : [],
    })),
    sources: [{ url: source, title: "Source article", publisher: new URL(source).hostname }],
  };
}
function scenes(n: number) {
  const components = ["headline_card", "stat_callout", "bullet_list", "source_card", "end_card"];
  return {
    styleSlug: "news-in-24-hours",
    scenes: Array.from({ length: n }, (_, i) => ({
      id: "S" + (i + 1),
      component: components[i % components.length],
      props: {},
      lineIds: ["L" + (i + 1)],
      transition: i === 0 ? "cut" : "fade",
    })),
  };
}

/** Rendered frames and videos on disk from earlier production runs, as storage keys. */
async function framesOnDisk(objects: string | undefined) {
  if (!objects) return { frames: [] as string[], renders: [] as string[] };
  const frames: string[] = [];
  const renders: string[] = [];
  const videos = await readdir(join(objects, "videos")).catch(() => [] as string[]);
  for (const v of videos) {
    const runs = await readdir(join(objects, "videos", v, "production")).catch(
      () => [] as string[],
    );
    for (const run of runs) {
      const dir = join("videos", v, "production", run, "9x16");
      const files = await readdir(join(objects, dir)).catch(() => [] as string[]);
      for (const n of [1, 3, 5, 7, 9, 11, 13])
        if (files.includes(`scene-${n}.png`)) frames.push(join(dir, `scene-${n}.png`));
      if (files.includes("video.mp4")) renders.push(join(dir, "video.mp4"));
    }
  }
  return { frames, renders };
}

async function media(db: Db, objects?: string) {
  const disk = await framesOnDisk(objects);
  const frames = (
    await db.query<{ storage_key: string }>(
      `SELECT DISTINCT storage_key FROM artifacts WHERE kind='thumbnail' AND storage_key IS NOT NULL`,
    )
  ).rows.map((r) => r.storage_key);
  const renders = (
    await db.query<{ storage_key: string }>(
      `SELECT storage_key FROM artifacts WHERE kind='render' AND variant='9:16' AND storage_key IS NOT NULL ORDER BY created_at`,
    )
  ).rows.map((r) => r.storage_key);
  return { frames: [...frames, ...disk.frames], renders: [...renders, ...disk.renders] };
}

/** Seed the world. Returns false when it was already there. */
export async function seedWorld(db: Db, now: Date, objects?: string): Promise<boolean> {
  if ((await db.query("SELECT 1 FROM system_flags WHERE key='seed_world'")).rows.length)
    return false;
  const { frames, renders } = await media(db, objects);
  let frame = 0;
  const at = (minutes: number) => new Date(+now + minutes * MIN);
  const opts = (minutes = 0) => ({ actor: "seed", at: at(minutes) });

  // Brands, each with its own niche and slots around now.
  const demo = (
    await db.query<{ profile: unknown }>("SELECT profile FROM brands WHERE id=$1", [DEMO_BRAND_ID])
  ).rows[0]!.profile as BrandProfile;
  for (const b of brands) {
    const profile = BrandProfile.parse({
      ...demo,
      niche: b.niche,
      postingSlots: [
        ...b.youtube.map((m) => ({
          platform: "youtube",
          days: [0, 1, 2, 3, 4, 5, 6],
          time: wall(at(m)),
        })),
        ...b.instagram.map((m) => ({
          platform: "instagram",
          days: [0, 1, 2, 3, 4, 5, 6],
          time: wall(at(m)),
        })),
      ],
    });
    await db.query(
      `INSERT INTO brands (id, slug, name, language, autonomy_mode, profile, created_at, updated_at)
 VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$7) ON CONFLICT (id) DO NOTHING`,
      [
        b.id,
        b.slug,
        b.name,
        b.language,
        b.slug === "khel-abhi" ? "approve_flagged" : "approve_all",
        JSON.stringify(profile),
        now,
      ],
    );
    await db.query(
      "INSERT INTO brand_styles (brand_id, style_id) VALUES ($1,$2),($1,$3) ON CONFLICT DO NOTHING",
      [b.id, NEWS_STYLE_ID, EXPLAINER_STYLE_ID],
    );
  }
  const brandOf = (slug: string) =>
    slug === "demo" ? DEMO_BRAND_ID : brands.find((b) => b.slug === slug)!.id;

  // Accounts: every active brand has fake accounts in dry run. Kisan Weekly is not connected yet.
  const accounts = new Map<string, string>();
  for (const slug of ["demo", "desi-founders", "paisa-simplified", "khel-abhi", "science-in-60"])
    for (const platform of ["youtube", "instagram"] as const) {
      const a = await ensureAccount(db, brandOf(slug), platform, "dry_run");
      await db.query("UPDATE accounts SET last_health_check_at=$2, external_id=$3 WHERE id=$1", [
        a.id,
        at(-40),
        (platform === "youtube" ? "UC" : "@") + slug.replace(/-/g, ""),
      ]);
      accounts.set(slug + ":" + platform, a.id);
    }
  await db.query(
    "UPDATE accounts SET status='auth_error', status_reason='Token expired; reconnect to keep posting' WHERE id=$1",
    [accounts.get("paisa-simplified:instagram")],
  );
  const demoSlots = { youtube: "18:30", instagram: "21:00" };

  async function candidate(
    slug: string,
    title: string,
    source: string,
    numbers: { outlier: number; velocity: number; score: number },
    reason: string,
    minutes: number,
  ) {
    const c = await upsertCandidate(
      db,
      brandOf(slug),
      {
        title,
        source: source as "rss",
        sourceItemId: slug + ":" + title.slice(0, 24),
        url: "https://example.org/" + encodeURIComponent(title.slice(0, 32)),
        stats: {},
      },
      at(minutes),
    );
    await db.query(
      `UPDATE candidates SET outlier_score=$2, velocity=$3, score=$4, verdict='shortlisted', verdict_reason=$5,
 verdict_by='scout', verdict_at=$6 WHERE id=$1`,
      [c!.candidateId, numbers.outlier, numbers.velocity, numbers.score, reason, at(minutes)],
    );
    return c!.candidateId;
  }
  async function video(
    slug: string,
    topic: string,
    extra: { candidate?: string; sensitive?: boolean; freshness?: number; minutes?: number } = {},
  ) {
    const { videoId } = await createVideo(
      db,
      {
        brandId: brandOf(slug),
        topic,
        styleId: NEWS_STYLE_ID,
        candidateId: extra.candidate as never,
        sensitive: extra.sensitive,
        freshnessDeadline: extra.freshness !== undefined ? at(extra.freshness) : undefined,
      },
      opts(extra.minutes ?? -300),
    );
    return videoId;
  }
  async function walk(id: VideoId, to: string[]) {
    const events: Record<string, object> = {
      approved: { type: "topic_approved" },
      scripted: { type: "script_written" },
      planned: { type: "scenes_planned" },
      rendered: { type: "render_completed" },
      packaged: { type: "package_built" },
    };
    for (const s of to) await applyVideoEvent(db, id, events[s] as never, opts(-200));
  }
  async function pictures(id: VideoId) {
    if (frames.length) {
      await saveArtifact(db, {
        videoId: id,
        kind: "thumbnail",
        storageKey: frames[frame++ % frames.length],
        createdBy: "seed",
      });
    }
    if (renders.length)
      await saveArtifact(db, {
        videoId: id,
        kind: "render",
        variant: "9:16",
        storageKey: renders[frame % renders.length],
        createdBy: "seed",
        content: { aspect: "9:16" },
      });
  }
  async function words(id: VideoId, title: string, lines: string[]) {
    await saveArtifact(db, {
      videoId: id,
      kind: "script",
      content: script(title, lines, "https://www.reuters.com/technology/"),
      createdBy: "seed",
    });
    await saveArtifact(db, {
      videoId: id,
      kind: "scene_plan",
      content: scenes(lines.length),
      createdBy: "seed",
    });
  }
  async function held(
    id: VideoId,
    review: ReviewScores | null,
    reason: string,
    detail?: string,
    minutes = -45,
  ) {
    if (review) {
      const { artifact } = await saveArtifact(db, {
        videoId: id,
        kind: "package",
        content: { title: "Package" },
        createdBy: "seed",
      });
      await saveReview(db, {
        videoId: id,
        attempt: 1,
        packageArtifactId: artifact.id,
        scores: review,
        verdict: reason === "reviewer_unsure" ? "needs_human" : "pass",
        summary:
          reason === "reviewer_unsure"
            ? "One figure could not be matched to its source; the rest is strong."
            : "Clean on every check.",
        reviewer: "reviewer",
        at: at(minutes - 5),
      });
      await applyVideoEvent(db, id, { type: "review_recorded" }, opts(minutes - 4));
    }
    await applyVideoEvent(db, id, { type: "escalated", reason } as never, {
      ...opts(minutes),
      detail,
    });
  }
  async function publish(
    id: VideoId,
    slug: string,
    platform: Platform,
    slot: Date,
    status: string,
    extra: { reason?: string; confirmed?: Date; url?: string } = {},
  ) {
    await db.query(
      `INSERT INTO publications (video_id, account_id, platform, idempotency_key, slot_at, status, status_reason,
 confirmed_at, published_at, platform_url, platform_post_id, slot_reason, mode, created_at, updated_at)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,'next free with quota','dry_run',$11,$11)`,
      [
        id,
        accounts.get(slug + ":" + platform),
        platform,
        id + ":" + platform,
        slot,
        status,
        extra.reason ?? null,
        extra.confirmed ?? null,
        extra.url ?? null,
        extra.url ? "post-" + id.slice(0, 8) : null,
        at(-120),
      ],
    );
  }

  // ---- Ideas: candidates the editor-in-chief has not ruled on.
  const ideas: [
    string,
    string,
    string,
    { outlier: number; velocity: number; score: number },
    string,
  ][] = [
    [
      "desi-founders",
      "Zepto's founders on opening 300 dark stores in 90 days",
      "youtube_channel",
      { outlier: 4.2, velocity: 1820, score: 0.86 },
      "Founder story with a number hook, the channel's best format.",
    ],
    [
      "science-in-60",
      "Why ISRO's SpaDeX docking needed three attempts",
      "rss",
      { outlier: 2.1, velocity: 640, score: 0.74 },
      "Fresh result with a clear why; no repeat in 60 days.",
    ],
    [
      "khel-abhi",
      "रोहित शर्मा ने बताया 2027 वर्ल्ड कप का प्लान",
      "youtube_chart",
      { outlier: 6.8, velocity: 5400, score: 0.91 },
      "Rising fast on the India chart; on-brand and not covered yet.",
    ],
  ];
  for (const [slug, title, source, n, reason] of ideas) {
    const c = await candidate(slug, title, source, n, reason, -35);
    await video(slug, title, { candidate: c, freshness: 600, minutes: -30 });
  }

  // ---- Needs you: one card for each reason the operator is asked.
  const passing = await video(
    "demo",
    "Apple's on-device model beats GPT-4o mini on three benchmarks",
    {
      freshness: 480,
    },
  );
  await walk(passing, ["approved", "scripted", "planned", "rendered", "packaged"]);
  await words(passing, "Apple's on-device model beats GPT-4o mini", [
    "Apple just shipped a model that runs on your phone and beats a cloud model on three tests.",
    "It scored 71 on MMLU against 68 for GPT-4o mini, according to Apple's own paper.",
    "The catch: the benchmarks are Apple's choice, and independent tests are a week away.",
    "Follow for tomorrow's rundown.",
  ]);
  await pictures(passing);
  await held(
    passing,
    scores(),
    "awaiting_approval",
    "Approve all: final sign-off before scheduling",
    -20,
  );

  const unsure = await video(
    "desi-founders",
    "OYO's first hotel had 11 rooms. Ritesh Agarwal on the year it almost closed",
    {
      freshness: 900,
    },
  );
  await walk(unsure, ["approved", "scripted", "planned", "rendered", "packaged"]);
  await words(unsure, "OYO's first hotel had 11 rooms", [
    "OYO's first hotel had eleven rooms and one shared bathroom.",
    "By 2019 the company listed more than 1.2 million rooms, it told investors.",
    "Ritesh Agarwal says the year it almost closed taught him one rule.",
    "Follow for one founder story a day.",
  ]);
  await pictures(unsure);
  await held(
    unsure,
    scores({
      facts: [
        3,
        "The 1.2 million rooms figure is from a 2019 deck; the cited page does not show it.",
      ],
      sameness: [4, "Similar hook to Tuesday's video but a different founder and layout."],
    }),
    "reviewer_unsure",
    "Reviewer unsure about one figure",
    -55,
  );

  const sensitive = await video(
    "paisa-simplified",
    "SIP or FD after the RBI rate cut: what changes for your savings",
    {
      sensitive: true,
      freshness: 300,
    },
  );
  await held(
    sensitive,
    null,
    "sensitive_topic",
    "Money advice is a sensitive topic. Approve only as news, never advice.",
    -80,
  );

  const unavailable = await video("khel-abhi", "कबड्डी लीग में पटना की लगातार पाँचवीं जीत", {
    freshness: 720,
  });
  await walk(unavailable, ["approved", "scripted", "planned", "rendered", "packaged"]);
  await pictures(unavailable);
  await held(unavailable, null, "reviewer_unavailable", "The reviewer timed out three times", -15);

  const topic = await video(
    "science-in-60",
    "Webb finds water vapour around a rocky planet 40 light years away",
    {
      freshness: 1400,
    },
  );
  await held(topic, null, "awaiting_approval", "Approve all: topic sign-off", -10);

  // ---- Being made: one at each stage, each with its progress line.
  const making: [string, string, string[], string, string, string, number][] = [
    [
      "paisa-simplified",
      "Why UPI payments stopped for 40 minutes on Friday",
      ["approved"],
      "writer",
      "Writing the script in Hinglish",
      "Draft 2 of 3",
      -6,
    ],
    [
      "khel-abhi",
      "बुमराह की वापसी पर BCCI का अपडेट",
      ["approved", "scripted"],
      "scene planner",
      "Checking the claims against two sources",
      "4 of 6 claims checked",
      -2,
    ],
    [
      "desi-founders",
      "From ₹90 a month at a cinema to ₹40,000: a projectionist's second act",
      ["approved", "scripted", "planned"],
      "producer",
      "Rendering scene 6 of 11",
      "9:16 first, then 16:9",
      -1,
    ],
    [
      "science-in-60",
      "The Moon is shrinking, and it is causing moonquakes",
      ["approved", "scripted", "planned", "rendered"],
      "packager",
      "Scoring 10 titles down to 1",
      "Thumbnail 2 of 3 rendered",
      -4,
    ],
  ];
  for (const [slug, title, path, stage, activity, detail, minutes] of making) {
    const id = await video(slug, title);
    await walk(id, path);
    await setVideoProgress(db, { videoId: id, stage, activity, detail, at: at(minutes) });
  }

  // ---- Scheduled: booked for later today and tomorrow.
  const scheduled: [string, string, Record<string, number>][] = [
    [
      "desi-founders",
      "Nykaa's Falguni Nayar started at 50 with one rule about inventory",
      { youtube: 150, instagram: 300 },
    ],
    [
      "science-in-60",
      "A 2,000-year-old computer, read with X-rays",
      { youtube: 270, instagram: 480 },
    ],
    ["khel-abhi", "रणजी ट्रॉफी: 17 साल के ओपनर का दोहरा शतक", { youtube: 330, instagram: 90 }],
  ];
  for (const [slug, title, slots] of scheduled) {
    const id = await createVideoAt(db, "scheduled", { brandId: brandOf(slug), topic: title });
    await pictures(id);
    for (const [platform, minutes] of Object.entries(slots))
      await publish(id, slug, platform as Platform, slotAt(now, wall(at(minutes))), "scheduled");
  }
  const tomorrow = await createVideoAt(db, "scheduled", {
    brandId: DEMO_BRAND_ID,
    topic: "India's chip fab in Dholera passes its first wafer test",
  });
  await pictures(tomorrow);
  for (const platform of ["youtube", "instagram"] as const)
    await publish(tomorrow, "demo", platform, slotAt(now, demoSlots[platform], 1), "scheduled");

  // ---- Posted today, including a split outcome: YouTube public, Instagram held.
  const posted: [string, string, Record<string, number>][] = [
    ["khel-abhi", "स्मृति मंधाना का 50 गेंदों में शतक, भारत 2-0 से आगे", { youtube: -200 }],
    [
      "desi-founders",
      "Boat's founder on the ₹500 earphone that built a ₹3,000 crore brand",
      { youtube: -150, instagram: -70 },
    ],
  ];
  for (const [slug, title, slots] of posted) {
    const id = await createVideoAt(db, "scheduled", { brandId: brandOf(slug), topic: title });
    await pictures(id);
    for (const [platform, minutes] of Object.entries(slots)) {
      const slot = slotAt(now, wall(at(minutes)));
      await publish(id, slug, platform as Platform, slot, "confirmed", {
        confirmed: new Date(+slot + 16 * MIN),
        url:
          platform === "youtube"
            ? "https://www.youtube.com/shorts/" + id.slice(0, 11)
            : "https://www.instagram.com/reel/" + id.slice(0, 11),
      });
    }
    await applyVideoEvent(db, id, { type: "publish_confirmed" }, opts(-40));
  }
  const split = await createVideoAt(db, "scheduled", {
    brandId: brandOf("science-in-60"),
    topic: "Voyager 1 is talking again after five months of gibberish",
  });
  await pictures(split);
  await publish(split, "science-in-60", "instagram", slotAt(now, wall(at(-110))), "confirmed", {
    confirmed: at(-92),
    url: "https://www.instagram.com/reel/" + split.slice(0, 11),
  });
  await publish(split, "science-in-60", "youtube", slotAt(now, wall(at(270)), 1), "held", {
    reason: "YouTube upload timed out; checking the channel before any retry",
  });

  // A paused Instagram account for Paisa Simplified leaves its slot held.
  const paisaHeld = await createVideoAt(db, "scheduled", {
    brandId: brandOf("paisa-simplified"),
    topic: "Gold crosses ₹80,000: what pushed it this week",
  });
  await pictures(paisaHeld);
  await publish(paisaHeld, "paisa-simplified", "instagram", slotAt(now, wall(at(420))), "held", {
    reason: "Instagram token expired. Reconnect the account in Accounts.",
  });
  await publish(paisaHeld, "paisa-simplified", "youtube", slotAt(now, wall(at(210))), "scheduled");

  // ---- Research polls for Autopilot, and the publisher's heartbeat.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  for (const slug of ["desi-founders", "paisa-simplified", "khel-abhi", "science-in-60"])
    for (const [source, fetched, fresh] of [
      ["youtube_channel", 120, 18],
      ["youtube_chart", 50, 9],
      ["rss", 86, 31],
      ["reddit", 64, 12],
      ["hackernews", 30, 0],
    ] as const)
      await recordScoutPoll(db, brandOf(slug), day, {
        source,
        startedAt: at(-50),
        finishedAt: at(-49),
        status: source === "reddit" && slug === "khel-abhi" ? "failed" : "ok",
        fetched,
        newItems: fresh,
        refreshedItems: fetched - fresh,
        errorCategory: source === "reddit" && slug === "khel-abhi" ? "timeout" : null,
      });
  await publisherHeartbeat(db, "dry_run", at(-1));
  await setPublishingPaused(db, false, at(-600));
  await db.query(
    "INSERT INTO system_flags (key, value, updated_at) VALUES ('seed_world', 'true'::jsonb, $1)",
    [now],
  );
  return true;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  const i = process.argv.indexOf("--dir");
  // Paths default to the repository's .studio folder, wherever this is run from.
  const root = resolve(import.meta.dirname, "../../..");
  const dir = resolve(i > 0 ? process.argv[i + 1]! : join(root, ".studio/pglite"));
  const db = await openEmbedded(dir);
  try {
    await migrate(db, join(root, "packages/db/migrations"));
    await seedDemo(db);
    const done = await seedWorld(db, new Date(), join(root, ".studio/objects"));
    console.log(done ? "Seeded six brands into " + dir : "Already seeded: " + dir);
  } finally {
    await db.close();
  }
}
