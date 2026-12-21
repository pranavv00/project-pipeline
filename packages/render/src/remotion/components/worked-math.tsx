import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { ComponentProps } from "@studio/core";
import type { Rect } from "../../layout/safe-area";
import { fitText, place, type PlacedText, type TextSpec } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import {
  countProgress,
  countUp,
  enter,
  landPop,
  msToFrames,
  revealTimes,
  sceneFrame,
} from "../motion";
import { Card, inkOn, labels, riseStyle, TextBlock } from "../ui";
import { Headline, untabular } from "./kit";

type Props = ComponentProps["worked_math"];

const PAD = 44;
/** The column the operator sits in, left of each label. */
const OP_W = 64;

/**
 * A worked rupee example set like a bill: the lines, a rule, and the result
 * counting up to land when the voice says it. Always tagged as an example.
 */
function layout(props: Props, ctx: SceneContext) {
  // Everything shrinks together until the title, the bill and the note fit the scene.
  for (let k = 1; ; k *= 0.93) {
    const built = build(props, ctx, k);
    if (built.group <= ctx.stage.content.h || k < 0.5) {
      if (built.group > ctx.stage.content.h)
        for (const t of Object.values(built.texts)) t.overflow = true;
      return built;
    }
  }
}

function build(props: Props, { stage, tokens, language }: SceneContext, k: number) {
  const z = (n: number) => Math.round(n * k);
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1440);
  const x = c.x + (c.w - w) / 2;
  const texts: Record<string, PlacedText> = {};
  const band = tokens.look.emphasis === "band";
  const title = fitText(
    {
      text: props.title,
      role: "display",
      weight: 800,
      size: z(portrait ? 74 : 82),
      minSize: 34,
      maxLines: 2,
      lineHeight: band ? 1.14 : 1.04,
      letterSpacing: -0.015,
      uppercase: tokens.look.uppercaseHeadlines,
    },
    w - (band ? 40 : 0),
    tokens.fonts,
  );
  const tag = fitText(
    {
      text: labels(language).example,
      role: "body",
      weight: 700,
      size: portrait ? 30 : 28,
      minSize: 22,
      maxLines: 1,
      lineHeight: 1.7,
      letterSpacing: 0.12,
      uppercase: true,
    },
    w * 0.5,
    tokens.fonts,
  );
  const inner = w - PAD * 2;
  const rowSize = z(portrait ? 48 : 56);
  const labelSpec = (text: string, size: number): TextSpec => ({
    text,
    role: "body",
    weight: 600,
    size,
    minSize: 28,
    maxLines: portrait ? 3 : 2,
    lineHeight: 1.2,
  });
  const valueSpec = (text: string, size: number, weight = 700): TextSpec => ({
    text,
    role: "display",
    weight,
    size,
    minSize: 30,
    maxLines: 1,
    lineHeight: 1.2,
    align: "right",
    tabular: true,
  });
  const valueW = inner * 0.42;
  const labelW = inner - OP_W - valueW - 24;
  const rows = props.rows.map((r) => ({
    label: fitText(labelSpec(r.label, rowSize), labelW, tokens.fonts),
    value: fitText(valueSpec(r.value, rowSize), valueW, tokens.fonts),
  }));
  const resultSize = z(portrait ? 96 : 112);
  const result = {
    label: fitText(
      { ...labelSpec(props.result.label, rowSize), weight: 700 },
      inner - valueW * 1.15,
      tokens.fonts,
    ),
    value: fitText(valueSpec(props.result.value, resultSize, 800), valueW * 1.15, tokens.fonts),
  };
  const note = props.note
    ? fitText(
        {
          text: props.note,
          role: "body",
          weight: 500,
          size: z(portrait ? 38 : 34),
          minSize: 26,
          maxLines: 2,
          lineHeight: 1.3,
        },
        w,
        tokens.fonts,
      )
    : null;
  const rowGap = z(portrait ? 34 : 26);
  const rowsH = rows.reduce((h, r) => h + Math.max(r.label.height, r.value.height) + rowGap, 0);
  const ruleGap = z(portrait ? 36 : 28);
  const resultH = Math.max(result.label.height, result.value.height);
  const cardH = PAD + rowsH + ruleGap + resultH + PAD;
  const titleGap = z(portrait ? 52 : 40);
  const noteGap = z(portrait ? 36 : 28);
  const group = title.height + titleGap + cardH + (note ? noteGap + note.height : 0);
  const anchor = tokens.look.anchor;
  let y =
    anchor === "top"
      ? c.y
      : anchor === "bottom"
        ? c.y + c.h - group
        : c.y + Math.max(0, (c.h - group) / 2);
  y = Math.max(c.y, Math.round(y));
  texts.title = place(title, { x: x + (band ? 20 : 0), y, w: title.width + 1, h: title.height });
  y += title.height + titleGap;
  const card: Rect = { x, y, w, h: cardH };
  texts.tag = place(tag, {
    x: x + w - tag.width - PAD - 20,
    y: y - tag.height / 2,
    w: tag.width,
    h: tag.height,
  });
  let ry = y + PAD;
  const rowTops: number[] = [];
  rows.forEach((r, i) => {
    const h = Math.max(r.label.height, r.value.height);
    rowTops.push(ry);
    texts[`label${i}`] = place(r.label, { x: x + PAD + OP_W, y: ry, w: labelW, h: r.label.height });
    texts[`value${i}`] = place(r.value, {
      x: x + w - PAD - valueW,
      y: ry,
      w: valueW,
      h: r.value.height,
    });
    ry += h + rowGap;
  });
  const ruleY = ry - rowGap + ruleGap / 2;
  ry = ry - rowGap + ruleGap;
  texts.resultLabel = place(result.label, {
    x: x + PAD,
    y: ry + (resultH - result.label.height) / 2,
    w: inner - valueW * 1.15,
    h: result.label.height,
  });
  texts.resultValue = place(result.value, {
    x: x + w - PAD - valueW * 1.15,
    y: ry + (resultH - result.value.height) / 2,
    w: valueW * 1.15,
    h: result.value.height,
  });
  if (note) texts.note = place(note, { x, y: card.y + card.h + noteGap, w, h: note.height });
  return {
    texts,
    card,
    rowTops,
    ruleY,
    group,
    resultBox: { x, y: ry - ruleGap / 2, w, h: resultH + ruleGap / 2 + PAD },
  };
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, card, rowTops, ruleY, resultBox } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion, radius } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const times = revealTimes(
    ctx,
    props.rows.map((r) => `${r.label} ${r.value}`),
  ).map((t, i) => Math.max(t, motion.enterMs + i * motion.staggerMs * 2));
  const afterRows = times.at(-1)! + motion.enterMs;
  const { progress, landMs } = countProgress(
    frame,
    ctx,
    props.result.value,
    afterRows + 1100,
    afterRows,
  );
  const ruleIn = enter(frame, fps, motion, 0, Math.max(afterRows - 100, landMs - 1300));
  const landed = frame >= msToFrames(landMs, fps);
  const pop = landPop(frame, fps, landMs, 0.06);
  const result = texts.resultValue!;
  return (
    <AbsoluteFill>
      <Headline t={texts.title!} tokens={tokens} reveal={(i) => p(i)} />
      <div style={riseStyle(p(1), 40)}>
        <Card
          {...card}
          tokens={tokens}
          accentEdge={{ side: "top", color: colors.accent, size: 8 }}
        />
      </div>
      <div style={{ opacity: p(2), transform: `scale(${0.8 + 0.2 * p(2)})` }}>
        <div
          style={{
            position: "absolute",
            left: texts.tag!.rect.x - 20,
            top: texts.tag!.rect.y,
            width: texts.tag!.width + 40,
            height: texts.tag!.rect.h,
            borderRadius: Math.min(radius, texts.tag!.rect.h / 2),
            background: colors.text,
          }}
        />
        <TextBlock t={texts.tag!} color={inkOn(colors.text)} />
      </div>
      {props.rows.map((row, i) => {
        const q = enter(frame, fps, motion, 0, times[i]);
        const label = texts[`label${i}`]!;
        return (
          <div key={i} style={riseStyle(q, 18)}>
            {row.op && (
              <div
                style={{
                  position: "absolute",
                  left: card.x + 44,
                  top: rowTops[i],
                  width: 64,
                  height: label.leading,
                  lineHeight: `${label.leading}px`,
                  fontFamily: `"${tokens.fonts.mono}"`,
                  fontWeight: 600,
                  fontSize: label.fontSize * 1.1,
                  color: colors.accent,
                }}
              >
                {row.op === "-" ? "−" : row.op}
              </div>
            )}
            <TextBlock t={label} color={colors.text} />
            <TextBlock t={texts[`value${i}`]!} color={colors.text} />
          </div>
        );
      })}
      <div
        style={{
          position: "absolute",
          left: card.x + 44,
          top: ruleY - 2,
          width: (card.w - 88) * ruleIn,
          height: 4,
          background: colors.text,
          opacity: 0.8,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: resultBox.x,
          top: resultBox.y,
          width: resultBox.w,
          height: resultBox.h,
          background: `${colors.accent}1f`,
          borderRadius: `0 0 ${radius}px ${radius}px`,
          opacity: landed ? 1 : 0,
        }}
      />
      <TextBlock t={texts.resultLabel!} color={colors.text} style={{ opacity: ruleIn }} />
      <TextBlock
        t={progress >= 1 ? untabular(result) : result}
        lines={[countUp(result.lines[0]!, progress)]}
        color={colors.accent}
        style={{
          opacity: Math.min(1, ruleIn * 2),
          transform: `scale(${pop})`,
          transformOrigin: `${result.rect.w}px ${result.rect.h / 2}px`,
        }}
      />
      {texts.note && (
        <TextBlock t={texts.note} color={colors.muted} style={riseStyle(p(0, landMs + 200), 14)} />
      )}
    </AbsoluteFill>
  );
}

export const workedMath: ComponentDef<"worked_math"> = { layout, View };
