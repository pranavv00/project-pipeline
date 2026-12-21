import { AbsoluteFill, Freeze } from "remotion";
import { RenderInput, type ComponentId } from "@studio/core";
import { makeStage } from "../layout/safe-area";
import { fitText, place } from "../layout/text";
import { emphasisMark, emphasisTest, Headline } from "./components/kit";
import { SceneView, sceneFrames } from "./scene";
import { Background, inkOn, TextBlock } from "./ui";

/**
 * The cover (Shorts thumbnail, Reels cover, 16:9 thumbnail) in the video's own
 * look: the series kicker, a 3 to 6 word headline, and a miniature of the
 * video's hero scene, frozen once it has built. In 9:16 everything that reads
 * sits inside the centred 1080x1350 box, which survives the Reels 3:4 grid
 * crop and the 4:5 feed crop.
 */

export interface CoverProps extends Record<string, unknown> {
  input: RenderInput;
  headline: string;
  /** Words copied from the headline to set apart; numbers are set apart anyway. */
  emphasis?: string;
  /** Small label above the headline, such as the style's name. */
  series?: string;
}

/** Scenes that make a good miniature, best first. */
const HERO_ORDER: ComponentId[] = [
  "verdict_stamp",
  "document_highlight",
  "bar_chart",
  "line_chart",
  "worked_math",
  "code_block",
  "stat_callout",
  "flow_chain",
  "comparison",
  "map_callout",
];

/** Prefer the evidence behind the headline over repeating the number. */
export function heroScene(input: RenderInput) {
  for (const id of HERO_ORDER) {
    const scene = input.scenes.find((s) => s.component === id);
    if (scene) return scene;
  }
  return input.scenes[0]!;
}

/** The 9:16 box that survives the 3:4 and 4:5 crops. */
export const COVER_SAFE_9x16 = { x: 60, y: 285, w: 960, h: 1350 } as const;

/** Place the headline and miniature inside the cover crop. */
export function coverLayout({ input, headline, series }: CoverProps) {
  const portrait = input.aspect === "9:16";
  const tokens = input.tokens;
  const band = tokens.look.emphasis === "band";
  const box = portrait ? COVER_SAFE_9x16 : { x: 110, y: 110, w: 1700, h: 860 };
  const textW = portrait ? box.w : box.w * 0.5;
  const kicker = fitText(
    {
      text: series ? `${tokens.name} · ${series}` : tokens.name,
      role: "body",
      weight: 700,
      size: portrait ? 34 : 32,
      minSize: 24,
      maxLines: 1,
      lineHeight: 1.7,
      letterSpacing: 0.12,
      uppercase: true,
    },
    textW - 48,
    tokens.fonts,
  );
  const title = fitText(
    {
      text: headline,
      role: "display",
      weight: 800,
      size: portrait ? 150 : 132,
      minSize: 72,
      maxLines: portrait ? 3 : 4,
      lineHeight: band ? 1.14 : 1.0,
      letterSpacing: -0.03,
      uppercase: tokens.look.uppercaseHeadlines,
    },
    textW - (band ? 60 : 0),
    tokens.fonts,
  );
  const kickerRect = { x: box.x + 24, y: box.y, w: kicker.width, h: kicker.height };
  const titleY = box.y + kicker.height + (portrait ? 40 : 48);
  const texts = {
    kicker: place(kicker, kickerRect),
    title: place(title, {
      x: box.x + (band ? 30 : 0),
      y: titleY,
      w: title.width + 1,
      h: title.height,
    }),
  };
  // The miniature: below the headline in 9:16, to its right in 16:9.
  const top = titleY + title.height + 56;
  const mini = portrait
    ? { x: box.x, y: top, w: box.w, h: box.y + box.h - top }
    : { x: box.x + textW + 70, y: box.y, w: box.w - textW - 70, h: box.h };
  return { texts, box, mini, portrait };
}

/** Freeze the hero scene after its last reveal for the style cover. */
export function CoverComposition(props: CoverProps) {
  const input = RenderInput.parse(props.input);
  const { texts, mini, portrait } = coverLayout({ ...props, input });
  const tokens = input.tokens;
  const c = tokens.colors;
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const hero = heroScene(input);
  const { durationInFrames } = sceneFrames(hero, input.fps);
  // Late in the scene, once everything has built, but before any exit.
  const exitFrames = Math.ceil((tokens.motion.exitMs / 1000) * input.fps);
  // The receipt total can be the last spoken word. Freezing at 85% catches
  // a plausible but incorrect subtotal while the counter is still moving.
  const next = input.scenes[input.scenes.indexOf(hero) + 1];
  const settledFrame = Math.max(
    0,
    durationInFrames - 1 - (next?.transition === "cut" ? exitFrames : 0),
  );
  // Crop the hero frame to the scene's own space (no platform margins, no caption band) and scale it into the box.
  const src = makeStage(input.aspect, tokens.captions, { withCaptions: true }).content;
  const crop = { x: src.x - 24, y: src.y - 24, w: src.w + 48, h: src.h + 48 };
  const scale = Math.min(mini.w / crop.w, mini.h / crop.h);
  const w = crop.w * scale;
  const h = crop.h * scale;
  const x = mini.x + (mini.w - w) / 2;
  const y = mini.y + (mini.h - h) / 2;
  const kicker = texts.kicker;
  return (
    <AbsoluteFill>
      <Background tokens={tokens} width={width} height={height} frame={0} />
      <div
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: w,
          height: h,
          overflow: "hidden",
          borderRadius: Math.max(8, tokens.radius),
          boxShadow: `0 30px 80px -20px #00000066, 0 0 0 3px ${c.text}22`,
        }}
      >
        <div
          style={{
            width,
            height,
            transform: `scale(${scale}) translate(${-crop.x}px, ${-crop.y}px)`,
            transformOrigin: "0 0",
            position: "relative",
          }}
        >
          <Background tokens={tokens} width={width} height={height} frame={0} />
          <Freeze frame={settledFrame}>
            <SceneView input={input} scene={hero} />
          </Freeze>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: kicker.rect.x - 24,
          top: kicker.rect.y,
          width: kicker.width + 48,
          height: kicker.rect.h,
          background: c.accent,
          borderRadius: Math.min(tokens.radius, kicker.rect.h / 2),
        }}
      />
      <TextBlock t={kicker} color={inkOn(c.accent)} />
      <Headline
        t={texts.title}
        tokens={tokens}
        mark={emphasisMark(tokens, emphasisTest(props.emphasis), 1)}
      />
    </AbsoluteFill>
  );
}
