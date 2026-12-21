import { BrandProfile, DesignTokens, StyleSpec } from "@studio/core";
import { addBrand, DEMO_BRAND_ID, DEMO_STYLE_SPECS, getBrandBySlug, type Db } from "@studio/db";
import { loadTokens } from "../../../render/src/tokens";
import samjho from "../../../../brain/samjho/brand.json";
import evalDaily from "../../../../brain/eval/brand.json";
import raasta from "../../../../brain/raasta/brand.json";
import socket from "../../../../brain/socket/brand.json";
import orbit from "../../../../brain/orbit/brand.json";

export const desks = [samjho, evalDaily, raasta, socket, orbit];
const days = [0, 1, 2, 3, 4, 5, 6];

/** Resolve the bundled base face and the individual desk's art direction. */
export function art(slug: string) {
  const d = desks.find((x) => x.slug === slug);
  if (!d) return loadTokens("demo");
  const base = loadTokens(d.language === "en" ? "demo" : "sample-hindi");
  return DesignTokens.parse({
    ...base,
    name: d.name,
    handle: "@" + slug,
    radius: 4 + desks.indexOf(d) * 6,
    fonts: { ...base.fonts, display: d.display, body: d.language === "hi" ? "Mukta" : "Inter" },
    colors: {
      ...base.colors,
      background: d.background,
      surface: d.background,
      text: "#FFFFFF",
      muted: "#CDD4DB",
      accent: d.accent,
      accentAlt: d.accentAlt,
      captionHighlight: d.accent,
      captionBackground: d.background,
    },
  });
}

/** Add the simulated brands without claiming an existing slug or style. */
export async function installBrands(db: Db, root: string) {
  for (const d of desks) {
    const profile = BrandProfile.parse({
      niche: d.niche,
      audience: d.audience,
      tone: d.tone,
      voice: { provider: "fake", voiceId: "simulated-" + d.slug, toneNotes: d.tone },
      designTokens: d.language === "en" ? "demo" : "sample-hindi",
      pronunciation: { UPI: "U P I", GPU: "G P U", SIM: "sim", EV: "E V", ISRO: "Isro" },
      postingSlots: d.slots.map((time, i) => ({
        time,
        platform: i < 2 ? "youtube" : "instagram",
        days,
      })),
      sources: {
        youtubeChannels: [{ channelId: "simulated-" + d.slug, name: d.name + " Watch" }],
        youtubeChart: { regionCode: "IN", videoCategoryId: "28" },
        rssFeeds: [{ name: d.name + " Wire", url: "https://" + d.slug + ".example/feed" }],
        subreddits: [d.slug + "India"],
        hackerNews: true,
        instagramAccounts: ["simulated_" + d.slug],
      },
      bannedTopics: ["celebrity gossip", "party politics"],
      dailyVideos: 2,
      dailyTopics: { min: 2, max: 6 },
    });
    const spec = StyleSpec.parse({
      ...DEMO_STYLE_SPECS["news-in-24-hours"],
      lengthSec: { min: 22, max: 40 },
      components: ["headline_card", "kinetic_captions", d.component, "source_card", "end_card"],
      beats: [
        { name: "hook", purpose: "Open with a viewer question", share: 0.15 },
        { name: "walkthrough", purpose: d.tone, share: 0.7 },
        { name: "close", purpose: "Offer a way to test it", share: 0.15 },
      ],
      titlePattern: "<Question> | " + d.name,
      notes: d.tone,
      captionStyle: d.language === "hi" ? "phrase_block" : "word_by_word",
    });
    const style = d.slug + "-short";
    await db.query("INSERT INTO styles(slug,name,description,spec) VALUES($1,$2,$3,$4::jsonb)", [
      style,
      d.style,
      d.tone,
      JSON.stringify(spec),
    ]);
    await addBrand(
      db,
      {
        slug: d.slug,
        name: d.name,
        language: d.language,
        styles: [style],
        profile,
      },
      root,
    );
    // Like operator-created brands, every desk starts on approve_all.
    await db.query("UPDATE brands SET autonomy_mode=$2 WHERE slug=$1", [d.slug, d.mode]);
  }
  return Promise.all(
    ["demo", ...desks.map((d) => d.slug)].map(async (slug) => (await getBrandBySlug(db, slug))!),
  );
}

type Slots = BrandProfile["postingSlots"];

/** Keep both daily slots visible on the seeded desk until reset. */
export async function extendDemoSlots(db: Db) {
  const demo = await getBrandBySlug(db, "demo");
  if (demo?.id !== DEMO_BRAND_ID) throw new Error("Missing Tech in 24 seed");
  const before = demo.profile.postingSlots;
  const after: Slots = [...before];
  for (const platform of ["youtube", "instagram"] as const) {
    const slots = before.filter((slot) => slot.platform === platform);
    if (slots.length !== 1) continue;
    const morning = platform === "youtube" ? "08:00" : "09:00";
    after.push({ platform, days, time: slots[0]!.time === morning ? "18:00" : morning });
  }
  if (after.length === before.length) return;
  await db.query(
    "UPDATE brands SET profile=jsonb_set(profile,'{postingSlots}',$2::jsonb) WHERE id=$1",
    [demo.id, JSON.stringify(after)],
  );
  return { before, after };
}
