import { z } from "zod";
import { SceneTransition } from "./components";
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a 6-digit hex colour");

/**
 * A brand's look. One JSON file per brand in `@studio/render`, read by every
 * component, so two brands never share a design.
 */
export const DesignTokens = z.object({
  name: z.string().min(1),
  colors: z.object({
    background: hexColor,
    surface: hexColor,
    text: hexColor,
    muted: hexColor,
    accent: hexColor,
    accentAlt: hexColor,
    positive: hexColor,
    negative: hexColor,
    captionText: hexColor,
    captionHighlight: hexColor,
    captionBackground: hexColor,
  }),
  fonts: z.object({
    display: z.string().min(1),
    body: z.string().min(1),
    mono: z.string().min(1),
    /**
     * Used for Devanagari text when the role's own face has no Devanagari.
     * Must be a bundled font.
     */
    devanagari: z.string().min(1),
    /** A serif for quoted documents. Falls back to the display face. */
    serif: z.string().min(1).optional(),
    /** Devanagari for headlines, when it should differ from `devanagari`. */
    devanagariDisplay: z.string().min(1).optional(),
  }),
  /** Corner radius in pixels at 1080 wide. */
  radius: z.number().min(0).max(80),
  motion: z.object({
    /** A cubic bezier, as CSS would write it. */
    easing: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    enterMs: z.number().positive(),
    staggerMs: z.number().nonnegative(),
    /** How long an element takes to leave before a cut. */
    exitMs: z.number().positive().default(220),
    /** The overlap between two scenes joined by a fade, slide or wipe. */
    transitionMs: z.number().positive().default(360),
  }),
  captions: z.object({
    position: z.enum(["bottom", "middle"]),
    maxWordsPerLine: z.int().min(1).max(8),
    uppercase: z.boolean(),
    /** How a caption line is set apart from the picture. */
    treatment: z.enum(["pill", "band", "outline", "plain"]).default("pill"),
    /** How the word being spoken is marked. */
    activeWord: z.enum(["color", "box", "underline"]).default("underline"),
  }),
  /** The handle shown on end cards and thumbnails. */
  handle: z.string().min(1),
  /**
   * The look's grammar beyond colour and type: what the ground is, how cards
   * and emphasis are drawn. Each style look sets its own, so two styles read
   * differently even before their colours do.
   */
  look: z
    .object({
      /** The ground every scene sits on. */
      background: z.enum(["glow", "plain", "paper", "grid", "editor", "ink"]).default("glow"),
      /** Film grain over everything, 0 for none. */
      grain: z.number().min(0).max(0.2).default(0),
      /** How cards are drawn. */
      card: z.enum(["surface", "outline", "paper", "flat"]).default("surface"),
      /** How an emphasised word in a headline is drawn. */
      emphasis: z.enum(["color", "band", "marker", "underline"]).default("color"),
      /** Headlines in capitals. */
      uppercaseHeadlines: z.boolean().default(false),
      /** A thin bar along the top of the safe area showing how far through the video we are. */
      progress: z.boolean().default(false),
      /** Where a headline sits in the scene's space. */
      anchor: z.enum(["center", "top", "bottom"]).default("center"),
    })
    .default({
      background: "glow",
      grain: 0,
      card: "surface",
      emphasis: "color",
      uppercaseHeadlines: false,
      progress: false,
      anchor: "center",
    }),
});
export type DesignTokens = z.infer<typeof DesignTokens>;

export const LookPackId = z.enum([
  "engraving",
  "photo_print",
  "crt_green",
  "winter",
  "amber_crt",
  "neural_navy",
  "studio_clean",
  "newsroom",
  "one-chart-proof",
  "policy-to-wallet",
  "myth-vs-ledger",
  "minute-in-code",
  "paper-trail",
]);
export type LookPackId = z.infer<typeof LookPackId>;
export const ScoreStyleId = z.enum([
  "baroque_pluck",
  "tape_fifties",
  "terminal_pulse",
  "winter_drone",
  "fm_eighties",
  "neural_ambient",
  "neutral_bed",
]);
export type ScoreStyleId = z.infer<typeof ScoreStyleId>;
const unit = z.number().min(0).max(1);
export const Texture = z.strictObject({
  ground: z.enum(["paper", "photo", "crt", "glass", "flat", "glow"]),
  grain: unit.max(0.3),
  dust: unit,
  scratches: unit,
  vignette: unit,
  scanlines: unit,
  tint: hexColor.optional(),
  drift: z.enum(["none", "ken_burns", "float"]),
});
export type Texture = z.infer<typeof Texture>;
const base = DesignTokens.shape;
// Preserve absent fields, including those with defaults on the full schema. https://zod.dev/api
const patch = <T extends z.ZodObject>(schema: T) => schema.strict().partial();
export const DesignTokensPatch = z
  .strictObject({
    colors: patch(base.colors),
    fonts: patch(base.fonts),
    radius: base.radius,
    motion: patch(
      base.motion.extend({
        exitMs: base.motion.shape.exitMs.unwrap(),
        transitionMs: base.motion.shape.transitionMs.unwrap(),
      }),
    ),
    captions: patch(
      base.captions.extend({
        treatment: base.captions.shape.treatment.unwrap(),
        activeWord: base.captions.shape.activeWord.unwrap(),
      }),
    ),
    look: patch(
      base.look.unwrap().extend({
        background: base.look.unwrap().shape.background.unwrap(),
        grain: base.look.unwrap().shape.grain.unwrap(),
        card: base.look.unwrap().shape.card.unwrap(),
        emphasis: base.look.unwrap().shape.emphasis.unwrap(),
        uppercaseHeadlines: z.boolean(),
        progress: z.boolean(),
        anchor: base.look.unwrap().shape.anchor.unwrap(),
      }),
    ),
  })
  .partial();
export type DesignTokensPatch = z.infer<typeof DesignTokensPatch>;
export const LookPack = z.strictObject({
  id: LookPackId,
  label: z.string().trim().min(1).max(40),
  tokens: DesignTokensPatch,
  texture: Texture,
  illustrationLabel: z.boolean(),
  transitions: z.array(SceneTransition).min(1),
  score: ScoreStyleId,
});
export type LookPack = z.infer<typeof LookPack>;
/** Overlay a chapter palette while preserving brand fields omitted by the pack. */
export function applyLookPack(brand: DesignTokens, pack: LookPack) {
  const p = pack.tokens;
  return {
    tokens: DesignTokens.parse({
      ...brand,
      radius: p.radius ?? brand.radius,
      colors: { ...brand.colors, ...p.colors },
      fonts: { ...brand.fonts, ...p.fonts },
      motion: { ...brand.motion, ...p.motion },
      captions: { ...brand.captions, ...p.captions },
      look: { ...brand.look, ...p.look },
    }),
    texture: pack.texture,
  };
}
