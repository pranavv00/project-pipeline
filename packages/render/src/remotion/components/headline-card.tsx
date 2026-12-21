import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import { stack, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, holdDrift, msToFrames, sceneFrame } from "../motion";
import { inkOn, riseStyle, TextBlock } from "../ui";
import { driftStyle, emphasisMark, emphasisTest, Headline } from "./kit";

type Props = ComponentProps["headline_card"];

/** Room above the first line for the kicker's rule. */
const RULE = 44;

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const band = tokens.look.emphasis === "band";
  const w = portrait ? c.w : Math.min(c.w, 1560);
  // A band look pads each line, so the text column is inset by the band's padding.
  const inset = band ? 30 : 0;
  const rect = { x: c.x + inset, y: c.y + RULE, w: w - inset * 2, h: c.h - RULE };
  const items: StackItem[] = [];
  if (props.kicker) {
    items.push({
      key: "kicker",
      spec: {
        text: props.kicker,
        role: "body",
        weight: 700,
        size: portrait ? 36 : 32,
        minSize: 26,
        maxLines: 1,
        lineHeight: band ? 1.6 : 1.2,
        letterSpacing: 0.14,
        uppercase: true,
      },
      width: band ? Math.min(rect.w, portrait ? 620 : 760) - 40 : undefined,
      gapAfter: portrait ? 40 : 32,
    });
  }
  items.push({
    key: "headline",
    spec: {
      text: props.headline,
      role: "display",
      weight: 800,
      size: portrait ? 132 : 124,
      minSize: 64,
      keepWords: true,
      maxLines: portrait ? 6 : 3,
      lineHeight: band ? 1.14 : 1.0,
      letterSpacing: -0.025,
      uppercase: tokens.look.uppercaseHeadlines,
    },
    gapAfter: portrait ? 52 : 40,
  });
  if (props.subhead) {
    items.push({
      key: "subhead",
      spec: {
        text: props.subhead,
        role: "body",
        weight: 500,
        size: portrait ? 46 : 42,
        minSize: 32,
        maxLines: 3,
        lineHeight: 1.3,
      },
      width: Math.min(rect.w, portrait ? rect.w : 1240),
    });
  }
  const anchor = tokens.look.anchor;
  const { texts } = stack(
    items,
    rect,
    tokens.fonts,
    anchor === "top" ? "top" : anchor === "bottom" ? "bottom" : "center",
  );
  if (texts.kicker && band)
    texts.kicker = { ...texts.kicker, rect: { ...texts.kicker.rect, x: texts.kicker.rect.x + 20 } };
  return { texts };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const raw = useCurrentFrame();
  const frame = sceneFrame(raw, ctx);
  const { texts } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const headline = texts.headline!;
  const kicker = texts.kicker;
  const band = tokens.look.emphasis === "band";
  const lines = headline.lines.length;
  // Lines rise in one after another; the emphasis is drawn once the last line has landed.
  const lineIn = (i: number) => enter(frame, fps, motion, i + 1, 0, motion.enterMs * 1.1);
  const settled = motion.enterMs * 1.1 + motion.staggerMs * lines;
  const markDraw = enter(frame, fps, motion, 0, settled, 520);
  const top = kicker?.rect.y ?? headline.rect.y;
  const drift = holdDrift(Math.max(0, raw - msToFrames(settled, fps)), fps);
  return (
    <AbsoluteFill style={driftStyle(drift, headline.rect.x, headline.rect.y + headline.rect.h / 2)}>
      {kicker && band ? (
        <div style={{ opacity: p(0) }}>
          <div
            style={{
              position: "absolute",
              left: kicker.rect.x - 20,
              top: kicker.rect.y,
              width: (kicker.width + 40) * p(0),
              height: kicker.rect.h,
              background: colors.accent,
            }}
          />
          <TextBlock t={kicker} color={inkOn(colors.accent)} />
        </div>
      ) : (
        <>
          <div
            style={{
              position: "absolute",
              left: headline.rect.x,
              top: top - RULE + 8,
              width: 96 * p(0),
              height: 8,
              borderRadius: 4,
              background: colors.accent,
            }}
          />
          {kicker && <TextBlock t={kicker} color={colors.accent} style={riseStyle(p(0), 16)} />}
        </>
      )}
      <Headline
        t={headline}
        tokens={tokens}
        bandProgress={lineIn(0)}
        mark={emphasisMark(tokens, emphasisTest(props.emphasis), markDraw)}
        reveal={lineIn}
      />
      {texts.subhead && (
        <TextBlock t={texts.subhead} color={colors.muted} style={riseStyle(p(lines + 1), 24)} />
      )}
    </AbsoluteFill>
  );
}

export const headlineCard: ComponentDef<"headline_card"> = { layout, View };
