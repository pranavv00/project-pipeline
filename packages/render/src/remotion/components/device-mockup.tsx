import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, revealTimes, sceneFrame } from "../motion";
import { fontCss, inkOn, luminance, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["device_mockup"];

/**
 * A drawn phone or browser holding our own text, never a screenshot. In 9:16
 * the phone is large and runs off the bottom of the scene's space, fading
 * out above the captions; in 16:9 it stands at the left with the headline
 * beside it.
 */
function layout(props: Props, context: SceneContext, ratio = 1.55): ReturnType<typeof draw> {
  const drawn = draw(props, context, ratio);
  // The longest screens need a wider phone.
  const crowded = Object.values(drawn.texts).some((t) => t.overflow);
  return crowded && ratio > 1.25 ? layout(props, context, 1.25) : drawn;
}

function draw(props: Props, { stage, tokens }: SceneContext, ratio: number) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const texts: Record<string, PlacedText> = {};
  const phone = props.device === "phone";
  let area: Rect = c;
  let badge: Rect | null = null;
  // 16:9 phone: the phone takes the left 40 percent, the badge and title stand to its right.
  const side = !portrait && phone;
  if (props.badge) {
    const t = fitText(
      {
        text: props.badge,
        role: "body",
        weight: 700,
        size: portrait ? 36 : 34,
        minSize: 26,
        maxLines: 1,
        lineHeight: 1.75,
        align: "center",
        uppercase: true,
        letterSpacing: 0.06,
      },
      Math.min(c.w, 620) - 64,
      tokens.fonts,
    );
    const w = t.width + 64;
    if (!side) {
      badge = { x: c.x + (c.w - w) / 2, y: c.y, w, h: t.height };
      texts.badge = place(t, { x: badge.x + 32, y: badge.y, w: t.width, h: t.height });
      area = { ...c, y: c.y + t.height + 32, h: c.h - t.height - 32 };
    } else {
      texts.badge = place(t, { x: 0, y: 0, w: t.width, h: t.height });
    }
  }

  let body: Rect;
  let screen: Rect;
  let chrome: number;
  if (phone) {
    // Beside its headline the phone stands whole above the captions, so the height sets the width.
    const w = side ? Math.min(area.w * 0.36, area.h / ratio) : Math.min(area.w * 0.74, 640);
    const h = side ? area.h : w * 2.05;
    body = { x: side ? area.x + area.w * 0.06 : area.x + (area.w - w) / 2, y: area.y, w, h };
    const bezel = w * 0.04;
    screen = { x: body.x + bezel, y: body.y + bezel, w: w - bezel * 2, h: h - bezel * 2 };
    chrome = Math.round(w * 0.16);
  } else {
    const w = portrait ? area.w : Math.min(area.w, 1400);
    const h = Math.min(area.h, portrait ? w * 1.2 : area.h);
    body = { x: area.x + (area.w - w) / 2, y: area.y, w, h };
    screen = { x: body.x, y: body.y + 80, w, h: h - 80 };
    chrome = 0;
  }

  // What is visible of the screen: down to the bottom of the scene's space.
  const visibleBottom = Math.min(screen.y + screen.h, c.y + c.h);
  const unit = phone ? screen.w / 520 : Math.min(1.25, screen.w / 1000);
  const inner = {
    x: screen.x + 30 * unit,
    y: screen.y + chrome + 24 * unit,
    w: screen.w - 60 * unit,
    h: visibleBottom - (screen.y + chrome + 24 * unit) - (phone ? 60 : 30) * unit,
  };
  const items: StackItem[] = [];
  // Beside a 16:9 phone the title is the headline, so the screen does not repeat it.
  if (props.title && !side) {
    items.push({
      key: "title",
      spec: {
        text: props.title,
        role: "display",
        weight: 800,
        size: Math.round((phone ? 52 : 56) * unit),
        minSize: 24,
        maxLines: 2,
        lineHeight: 1.08,
      },
      gapAfter: Math.round(30 * unit),
    });
  }
  const pad = Math.round(20 * unit);
  props.lines.forEach((line, i) => {
    items.push({
      key: `line${i}`,
      spec: {
        text: line,
        role: "body",
        weight: i === 0 ? 700 : 600,
        size: Math.round((phone ? 38 : 40) * unit),
        minSize: 22,
        maxLines: 3,
        lineHeight: 1.25,
      },
      width: inner.w - pad * 2,
      gapAfter: pad * 2 + Math.round(10 * unit),
    });
  });
  const fitted = stack(
    items,
    { ...inner, x: inner.x + pad, y: inner.y + pad, h: inner.h - pad * 2, w: inner.w - pad * 2 },
    tokens.fonts,
    "top",
  );
  Object.assign(texts, fitted.texts);
  if (texts.title) texts.title = { ...texts.title, rect: { ...texts.title.rect, x: inner.x } };
  const cards = props.lines.map((_, i) => {
    const t = texts[`line${i}`]!;
    return { x: inner.x, y: t.rect.y - pad, w: inner.w, h: t.rect.h + pad * 2 };
  });

  let headline: PlacedText | undefined;
  if (side) {
    // Beside the phone: the badge over a headline made of the title, or the first line.
    const x = body.x + body.w + area.w * 0.08;
    const w = area.x + area.w - x;
    const sideItems: StackItem[] = [];
    if (texts.badge) {
      sideItems.push({
        key: "badgeSpacer",
        spec: { ...texts.badge.spec, text: props.badge! },
        gapAfter: 36,
        width: texts.badge.width,
      });
    }
    sideItems.push({
      key: "headline",
      spec: {
        text: props.title ?? props.lines[0]!,
        role: "display",
        weight: 800,
        size: 96,
        minSize: 52,
        maxLines: 3,
        lineHeight: 1.02,
        letterSpacing: -0.02,
        uppercase: tokens.look.uppercaseHeadlines,
      },
    });
    const s = stack(sideItems, { x, y: c.y, w, h: c.h }, tokens.fonts, "center");
    headline = s.texts.headline;
    if (s.texts.badgeSpacer) {
      const b = s.texts.badgeSpacer;
      badge = { x: b.rect.x, y: b.rect.y, w: b.width + 64, h: b.rect.h };
      texts.badge = place(texts.badge!, { x: b.rect.x + 32, y: b.rect.y, w: b.width, h: b.rect.h });
    }
    if (headline) texts.headline = headline;
  }
  return {
    texts,
    body,
    screen,
    chrome,
    cards,
    badge,
    phone,
    fadeFrom: c.y + c.h - 140,
    fadeTo: c.y + c.h,
  };
}

function StatusBar({
  x,
  y,
  w,
  h,
  color,
  font,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  font: string;
}) {
  const size = Math.round(h * 0.34);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, color }}>
      <div
        style={{
          position: "absolute",
          left: w * 0.1,
          top: h * 0.36,
          fontFamily: `"${font}"`,
          fontWeight: 700,
          fontSize: size,
        }}
      >
        9:41
      </div>
      <svg
        width={size * 3.4}
        height={size}
        viewBox="0 0 68 20"
        style={{ position: "absolute", right: w * 0.08, top: h * 0.4 }}
      >
        <rect x={0} y={12} width={4} height={8} rx={1} fill={color} />
        <rect x={6} y={8} width={4} height={12} rx={1} fill={color} />
        <rect x={12} y={4} width={4} height={16} rx={1} fill={color} />
        <rect x={18} y={0} width={4} height={20} rx={1} fill={color} />
        <rect
          x={34}
          y={2}
          width={28}
          height={16}
          rx={4}
          fill="none"
          stroke={color}
          strokeWidth={2}
        />
        <rect x={37} y={5} width={20} height={10} rx={2} fill={color} />
        <rect x={63} y={7} width={3} height={6} rx={1} fill={color} />
      </svg>
    </div>
  );
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, body, screen, chrome, cards, badge, phone, fadeFrom, fadeTo } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const times = revealTimes(ctx, props.lines).map((t) => Math.max(t, motion.enterMs));
  const light = luminance(colors.background) > 0.5;
  const screenGround = light ? "#FFFFFF" : "#0F1218";
  const screenText = light ? "#111318" : "#F2F4F8";
  const cardGround = light ? "#F1F2F5" : "#1A1F28";
  const side = Boolean(texts.headline);
  const fadeMask =
    phone && !side
      ? `linear-gradient(180deg, #000 0px, #000 ${fadeFrom}px, transparent ${fadeTo}px)`
      : undefined;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          inset: 0,
          ...riseStyle(p(0), 120),
          WebkitMaskImage: fadeMask,
          maskImage: fadeMask,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: body.x,
            top: body.y,
            width: body.w,
            height: body.h,
            borderRadius: phone ? body.w * 0.15 : Math.max(14, radius),
            background: phone ? "#16181D" : screenGround,
            border: phone ? `3px solid #3A3F48` : `2px solid ${colors.text}22`,
            boxShadow: `0 60px 140px -40px #000000${light ? "55" : "cc"}`,
          }}
        />
        {phone ? (
          <div
            style={{
              position: "absolute",
              left: screen.x,
              top: screen.y,
              width: screen.w,
              height: screen.h,
              borderRadius: body.w * 0.115,
              background: screenGround,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: (screen.w - screen.w * 0.3) / 2,
                top: chrome * 0.18,
                width: screen.w * 0.3,
                height: chrome * 0.3,
                borderRadius: chrome,
                background: "#000",
              }}
            />
            <StatusBar
              x={0}
              y={0}
              w={screen.w}
              h={chrome * 0.66}
              color={screenText}
              font={tokens.fonts.body}
            />
          </div>
        ) : (
          <>
            <div
              style={{
                position: "absolute",
                left: body.x + 30,
                top: body.y + 30,
                display: "flex",
                gap: 12,
              }}
            >
              {["#FF5F57", "#FEBC2E", "#28C840"].map((d) => (
                <div key={d} style={{ width: 20, height: 20, borderRadius: 10, background: d }} />
              ))}
            </div>
            <div
              style={{
                position: "absolute",
                left: body.x + body.w * 0.2,
                top: body.y + 18,
                width: body.w * 0.6,
                height: 44,
                borderRadius: 22,
                background: light ? "#EEF0F3" : "#1C2129",
              }}
            />
            <div
              style={{
                position: "absolute",
                left: body.x,
                top: body.y + 79,
                width: body.w,
                height: 2,
                background: `${colors.text}18`,
              }}
            />
          </>
        )}
        {texts.title && (
          <TextBlock t={texts.title} color={screenText} style={riseStyle(p(1), 16)} />
        )}
        {cards.map((card, i) => {
          const q = enter(frame, fps, motion, 0, times[i]);
          const first = i === 0;
          return (
            <div
              key={i}
              style={{
                opacity: Math.min(1, q * 1.6),
                transform: `translateY(${(1 - q) * 30}px) scale(${0.96 + 0.04 * q})`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: card.x,
                  top: card.y,
                  width: card.w,
                  height: card.h,
                  borderRadius: Math.max(14, Math.min(radius, 26)),
                  background: first ? colors.accent : cardGround,
                }}
              />
              <TextBlock t={texts[`line${i}`]!} color={first ? inkOn(colors.accent) : screenText} />
            </div>
          );
        })}
      </div>
      {texts.headline && (
        <TextBlock t={texts.headline} color={colors.text} reveal={(i) => p(i + 1)} />
      )}
      {badge && texts.badge && (
        <div
          style={{
            opacity: p(2),
            transform: `scale(${0.7 + 0.3 * p(2)})`,
            transformOrigin: `${badge.x + badge.w / 2}px ${badge.y + badge.h / 2}px`,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: badge.x,
              top: badge.y,
              width: badge.w,
              height: badge.h,
              borderRadius: badge.h / 2,
              background: colors.text,
            }}
          />
          <TextBlock
            t={texts.badge}
            color={colors.background}
            style={{ ...fontCss(texts.badge.font) }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
}

export const deviceMockup: ComponentDef<"device_mockup"> = { layout, View };
