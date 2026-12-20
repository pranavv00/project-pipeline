import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["device_mockup"];

const CARD_PAD = 26;

/** The device outline and the screen inside it. Drawn by us, never a screenshot. */
function deviceRects(
  device: Props["device"],
  area: Rect,
  portrait: boolean,
): { body: Rect; screen: Rect; chrome: number } {
  if (device === "phone") {
    // A squarer phone in 16:9, where height is short and width is plenty.
    const ratio = portrait ? 2.05 : 1.75;
    const h = Math.min(area.h, area.w * ratio);
    const w = h / ratio;
    const body = { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
    const bezel = w * 0.045;
    return {
      body,
      screen: { x: body.x + bezel, y: body.y + bezel, w: w - bezel * 2, h: h - bezel * 2 },
      chrome: Math.round(h * 0.055),
    };
  }
  const w = Math.min(area.w, area.h * 1.5);
  const h = Math.min(area.h, w * (portrait ? 1.15 : 0.72));
  const body = { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
  const bar = 76;
  return { body, screen: { x: body.x, y: body.y + bar, w, h: h - bar }, chrome: 0 };
}

function layout(props: Props, { stage, tokens }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const texts: Record<string, PlacedText> = {};
  let area: Rect = c;
  let badge: Rect | null = null;
  if (props.badge) {
    const t = fitText(
      {
        text: props.badge,
        role: "body",
        weight: 700,
        size: 34,
        minSize: 24,
        maxLines: 1,
        lineHeight: 1.7,
        align: "center",
      },
      Math.min(c.w, 560) - 56,
      tokens.fonts,
    );
    const w = t.width + 56;
    badge = { x: c.x + (c.w - w) / 2, y: c.y, w, h: t.height };
    texts.badge = place(t, { x: badge.x + 28, y: badge.y, w: t.width, h: t.height });
    area = { ...c, y: c.y + t.height + 28, h: c.h - t.height - 28 };
  }
  // In 16:9 a phone is too narrow to hold its text, so the cards float out beside it.
  const floating = !portrait && props.device === "phone";
  const { body, screen, chrome } = deviceRects(
    props.device,
    floating ? { ...area, x: area.x + area.w * 0.06, w: area.w * 0.3 } : area,
    portrait || floating,
  );
  const scale = floating
    ? 1.15
    : props.device === "phone"
      ? screen.w / 440
      : Math.min(1.3, Math.max(1, screen.w / 1000));
  const inner = floating
    ? { x: area.x + area.w * 0.4, y: area.y, w: area.w * 0.6, h: area.h }
    : {
        x: screen.x + 28 * scale,
        y: screen.y + chrome + 24 * scale,
        w: screen.w - 56 * scale,
        h: screen.h - chrome - 48 * scale,
      };
  const pad = Math.round(CARD_PAD * Math.min(1, scale));
  const items: StackItem[] = [];
  if (props.title) {
    items.push({
      key: "title",
      spec: {
        text: props.title,
        role: "body",
        weight: 700,
        size: Math.round(46 * scale),
        minSize: 20,
        maxLines: 3,
        lineHeight: 1.1,
      },
      gapAfter: Math.round(26 * scale),
    });
  }
  props.lines.forEach((line, i) => {
    items.push({
      key: `line${i}`,
      spec: {
        text: line,
        role: "body",
        weight: 700,
        size: Math.round(36 * scale),
        minSize: 18,
        maxLines: 3,
        lineHeight: 1.25,
        align: "center",
      },
      width: inner.w - pad * 2,
      gapAfter: pad * 2 + Math.round(12 * scale),
    });
  });
  // Cards add padding around each line, so the column is fitted a little short of the screen.
  const fitted = stack(
    items,
    { ...inner, y: inner.y + pad, h: inner.h - pad * 2 },
    tokens.fonts,
    floating ? "center" : "top",
  );
  Object.assign(texts, fitted.texts);
  const cards = props.lines.map((_, i) => {
    const t = texts[`line${i}`]!;
    return { x: inner.x, y: t.rect.y - pad, w: inner.w, h: t.rect.h + pad * 2 };
  });
  return { texts, body, screen, chrome, cards, badge, floating };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = useCurrentFrame();
  const { texts, body, screen, chrome, cards, badge, floating } = layout(props, ctx);
  const { colors, motion, radius } = ctx.tokens;
  const p = (i: number) => enter(frame, ctx.fps, motion, i);
  const phone = props.device === "phone";
  return (
    <AbsoluteFill>
      <div style={{ ...riseStyle(p(0), 60), position: "absolute", inset: 0 }}>
        <div
          style={{
            position: "absolute",
            left: body.x,
            top: body.y,
            width: body.w,
            height: body.h,
            borderRadius: phone ? body.w * 0.14 : radius,
            background: phone ? "#1B1F27" : colors.surface,
            border: `3px solid ${colors.text}2a`,
            boxShadow: `0 40px 120px ${colors.background}`,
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
              borderRadius: body.w * 0.11,
              background: colors.background,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: (screen.w - screen.w * 0.3) / 2,
                top: chrome * 0.3,
                width: screen.w * 0.3,
                height: chrome * 0.45,
                borderRadius: chrome,
                background: "#000",
              }}
            />
            {floating &&
              [0.32, 0.5, 0.5, 0.5].map((h, i) => (
                // A drawn app skeleton behind the floating cards.
                <div
                  key={i}
                  style={{
                    position: "absolute",
                    left: screen.w * 0.08,
                    top: chrome * 1.6 + i * screen.h * 0.2,
                    width: screen.w * (i === 0 ? 0.6 : 0.84),
                    height: screen.h * 0.16 * h,
                    borderRadius: 12,
                    background: i === 0 ? `${colors.text}26` : `${colors.text}12`,
                  }}
                />
              ))}
          </div>
        ) : (
          <>
            <div
              style={{
                position: "absolute",
                left: body.x + 30,
                top: body.y + 28,
                display: "flex",
                gap: 12,
              }}
            >
              {["#FF5F57", "#FEBC2E", "#28C840"].map((d) => (
                <div key={d} style={{ width: 18, height: 18, borderRadius: 9, background: d }} />
              ))}
            </div>
            <div
              style={{
                position: "absolute",
                left: body.x + body.w * 0.22,
                top: body.y + 18,
                width: body.w * 0.56,
                height: 40,
                borderRadius: 20,
                background: `${colors.text}14`,
              }}
            >
              <svg
                width={18}
                height={22}
                viewBox="0 0 18 22"
                style={{ position: "absolute", left: 18, top: 9 }}
              >
                <rect x={1} y={9} width={16} height={12} rx={3} fill={colors.muted} />
                <path
                  d="M4 9 V6 a5 5 0 0 1 10 0 V9"
                  stroke={colors.muted}
                  strokeWidth={2.5}
                  fill="none"
                />
              </svg>
            </div>
            <div
              style={{
                position: "absolute",
                left: screen.x,
                top: screen.y,
                width: screen.w,
                height: screen.h,
                background: colors.background,
                borderBottomLeftRadius: radius,
                borderBottomRightRadius: radius,
              }}
            />
          </>
        )}
        {texts.title && (
          <TextBlock t={texts.title} color={colors.text} style={riseStyle(p(1), 16)} />
        )}
        {cards.map((card, i) => (
          <div key={i} style={riseStyle(p(2 + i), 24)}>
            <div
              style={{
                position: "absolute",
                left: card.x,
                top: card.y,
                width: card.w,
                height: card.h,
                borderRadius: Math.min(radius, 24),
                background: i === 0 ? `${colors.accent}22` : colors.surface,
                border: i === 0 ? `2px solid ${colors.accent}` : `2px solid ${colors.text}12`,
              }}
            />
            <TextBlock t={texts[`line${i}`]!} color={colors.text} />
          </div>
        ))}
      </div>
      {badge && texts.badge && (
        <div style={{ opacity: p(4), transform: `scale(${0.8 + 0.2 * p(4)})` }}>
          <div
            style={{
              position: "absolute",
              left: badge.x,
              top: badge.y,
              width: badge.w,
              height: badge.h,
              borderRadius: badge.h / 2,
              background: colors.accent,
            }}
          />
          <TextBlock t={texts.badge} color={colors.background} />
        </div>
      )}
    </AbsoluteFill>
  );
}

export const deviceMockup: ComponentDef<"device_mockup"> = { layout, View };
