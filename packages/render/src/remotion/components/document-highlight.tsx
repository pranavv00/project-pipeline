import { Fragment } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { FileText } from "lucide-react";
import type { ComponentProps } from "@studio/core";
import { fitText, place, stack, type PlacedText, type StackItem } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter, msToFrames, sceneFrame, wordSpokenAt } from "../motion";
import { Card, fontCss, inkOn, labels, markStyle, riseStyle, TextBlock } from "../ui";

type Props = ComponentProps["document_highlight"];

const PAD = 52;
const ICON = 56;

/** The marker under the space between two marked words. */
const gapStyle = (ink: string, progress: number) => ({
  backgroundImage: `linear-gradient(${ink}, ${ink})`,
  backgroundRepeat: "no-repeat",
  backgroundSize: `${progress > 0 ? 100 : 0}% 0.9em`,
  backgroundPosition: "0 60%",
});

/** Which words of the excerpt (by index, splitting on spaces) fall inside the highlight. */
export function highlightedWords(excerpt: string, highlight: string): Set<number> {
  const start = excerpt.indexOf(highlight);
  const out = new Set<number>();
  if (start < 0) return out;
  const end = start + highlight.length;
  let at = 0;
  excerpt.split(" ").forEach((word, i) => {
    const from = at;
    const to = at + word.length;
    if (word && to > start && from < end) out.add(i);
    at = to + 1;
  });
  return out;
}

/**
 * A passage of a primary document on paper: its name and section above, the
 * excerpt set as read, and the words that matter marked with a highlighter
 * as the voice reaches them. What it means follows beneath the page.
 */
function layout(props: Props, { stage, tokens, language }: SceneContext) {
  const portrait = stage.aspect === "9:16";
  const c = stage.content;
  const w = portrait ? c.w : Math.min(c.w, 1600);
  const x = c.x + (c.w - w) / 2;
  const inner = w - PAD * 2;
  const serif = tokens.fonts.serif !== undefined;
  const texts: Record<string, PlacedText> = {};
  const doc = fitText(
    {
      text: props.document,
      role: "body",
      weight: 700,
      size: portrait ? 36 : 38,
      minSize: 26,
      maxLines: 2,
      lineHeight: 1.22,
    },
    inner - ICON - 24,
    tokens.fonts,
  );
  const section = props.section
    ? fitText(
        {
          text: props.section,
          role: "mono",
          weight: 500,
          size: portrait ? 30 : 28,
          minSize: 22,
          maxLines: 1,
          lineHeight: 1.3,
        },
        inner - ICON - 24,
        tokens.fonts,
      )
    : null;
  const headH = Math.max(ICON, doc.height + (section ? section.height + 4 : 0));
  const items: StackItem[] = [
    {
      key: "excerpt",
      spec: {
        text: props.excerpt,
        role: serif ? "serif" : "body",
        weight: serif ? 500 : 500,
        size: portrait ? 54 : 62,
        minSize: 32,
        maxLines: portrait ? 11 : 7,
        lineHeight: 1.36,
        balance: false,
      },
    },
  ];
  const plainItems: StackItem[] = [];
  if (props.plain) {
    plainItems.push(
      {
        key: "plainLabel",
        spec: {
          text: labels(language).means,
          role: "body",
          weight: 700,
          size: portrait ? 30 : 28,
          minSize: 22,
          maxLines: 1,
          lineHeight: 1.2,
          letterSpacing: 0.14,
          uppercase: true,
        },
        gapAfter: 16,
      },
      {
        key: "plain",
        spec: {
          text: props.plain,
          role: "display",
          weight: 800,
          size: portrait ? 60 : 66,
          minSize: 34,
          maxLines: 3,
          lineHeight: 1.1,
          letterSpacing: -0.01,
        },
      },
    );
  }
  // Fit page and meaning together: shrink both until the whole group fits the stage.
  const ruleGap = portrait ? 34 : 28;
  const plainGap = portrait ? 56 : 40;
  let scale = 1;
  for (;;) {
    const sized = (list: StackItem[]) =>
      list.map((it) => ({
        ...it,
        spec: { ...it.spec, size: Math.max(it.spec.minSize, Math.round(it.spec.size * scale)) },
      }));
    const page = stack(
      sized(items),
      { x: x + PAD, y: 0, w: inner, h: 10_000 },
      tokens.fonts,
      "top",
    );
    const meaning = plainItems.length
      ? stack(sized(plainItems), { x: x + 28, y: 0, w: w - 28, h: 10_000 }, tokens.fonts, "top")
      : null;
    const cardH = PAD + headH + ruleGap * 2 + page.height + PAD;
    const group = cardH + (meaning ? plainGap + meaning.height : 0);
    const atFloor = scale < 0.45;
    if (group <= c.h || atFloor) {
      const anchor = tokens.look.anchor;
      let y =
        anchor === "top" ? c.y : anchor === "bottom" ? c.y + c.h - group : c.y + (c.h - group) / 2;
      y = Math.max(c.y, Math.round(y));
      const card = { x, y, w, h: cardH };
      texts.document = place(doc, {
        x: x + PAD + ICON + 24,
        y: y + PAD + (section ? 0 : (headH - doc.height) / 2),
        w: inner - ICON - 24,
        h: doc.height,
      });
      if (section)
        texts.section = place(section, {
          x: x + PAD + ICON + 24,
          y: y + PAD + doc.height + 4,
          w: inner - ICON - 24,
          h: section.height,
        });
      const ruleY = y + PAD + headH + ruleGap;
      const ex = page.texts.excerpt!;
      texts.excerpt = {
        ...ex,
        overflow: ex.overflow || group > c.h,
        rect: { ...ex.rect, y: ruleY + ruleGap },
      };
      let plainBox = null;
      if (meaning) {
        const top = y + cardH + plainGap;
        for (const [k, t] of Object.entries(meaning.texts))
          texts[k] = {
            ...t,
            overflow: t.overflow || group > c.h,
            rect: { ...t.rect, y: t.rect.y + top },
          };
        plainBox = { x, y: top, w: 10, h: meaning.height };
      }
      return {
        texts,
        card,
        ruleY,
        iconAt: { x: x + PAD, y: y + PAD + (headH - ICON) / 2 },
        plainBox,
      };
    }
    scale *= 0.94;
  }
}

function View({ props, ctx }: { props: Props; ctx: SceneContext }) {
  const frame = sceneFrame(useCurrentFrame(), ctx);
  const { texts, card, ruleY, iconAt, plainBox } = layout(props, ctx);
  const { tokens, fps } = ctx;
  const { colors, motion } = tokens;
  const p = (i: number, delay = 0) => enter(frame, fps, motion, i, delay);
  const excerpt = texts.excerpt!;
  const marked = highlightedWords(props.excerpt, props.highlight);
  const count = marked.size;
  const sceneMs = (ctx.durationInFrames / fps) * 1000;
  // The marker starts on the first highlighted words as they are read, and moves at reading pace.
  const firstWords = props.highlight.split(" ").slice(0, 2).join(" ");
  const said = wordSpokenAt(ctx, firstWords);
  const markStart = Math.max(motion.enterMs * 2.5, said ?? sceneMs * 0.3);
  const perWord = 170;
  const order = [...marked].sort((a, b) => a - b);
  const markOf = (index: number) => {
    const k = order.indexOf(index);
    return interpolate(
      frame,
      [msToFrames(markStart + k * perWord, fps), msToFrames(markStart + (k + 1) * perWord, fps)],
      [0, 1],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );
  };
  const meaningAt = markStart + count * perWord + 300;
  // The look's highlight colour is the highlighter's ink.
  const ink = colors.captionHighlight;
  let index = 0;
  return (
    <AbsoluteFill>
      <div style={riseStyle(p(0), 60)}>
        <Card {...card} tokens={tokens} />
        <div
          style={{ position: "absolute", left: iconAt.x, top: iconAt.y, width: ICON, height: ICON }}
        >
          <FileText size={ICON} color={colors.accentAlt} strokeWidth={1.8} />
        </div>
        <TextBlock t={texts.document!} color={colors.text} />
        {texts.section && <TextBlock t={texts.section} color={colors.muted} />}
        <div
          style={{
            position: "absolute",
            left: card.x + PAD,
            top: ruleY,
            width: (card.w - PAD * 2) * p(1),
            height: 2,
            background: `${colors.text}33`,
          }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: excerpt.rect.x,
          top: excerpt.rect.y,
          width: excerpt.rect.w,
          ...fontCss(excerpt.font),
          fontSize: excerpt.fontSize,
          lineHeight: `${excerpt.leading}px`,
          whiteSpace: "pre",
          color: colors.text,
        }}
      >
        {excerpt.lines.map((line, i) => {
          const q = p(i + 2);
          return (
            <div
              key={i}
              style={{
                height: excerpt.leading,
                opacity: Math.min(1, q * 1.5),
                transform: `translateY(${(1 - q) * 16}px)`,
              }}
            >
              {line.split(" ").map((word, j) => {
                const at = index++;
                const hot = marked.has(at);
                const progress = hot ? markOf(at) : 0;
                // The space before a marked word is marked too when the word before it is, so the stroke is unbroken.
                const joined = j > 0 && hot && marked.has(at - 1);
                const space =
                  j > 0 ? joined ? <span style={{ ...gapStyle(ink, progress) }}> </span> : " " : "";
                return (
                  <Fragment key={j}>
                    {space}
                    <span
                      style={
                        hot
                          ? {
                              ...markStyle({
                                test: () => true,
                                mode: "marker",
                                color: `${ink}`,
                                text:
                                  progress > 0.5 ? inkOn(ink, "#111111", colors.text) : colors.text,
                                progress,
                              }),
                              backgroundSize: `${progress * 100}% 0.9em`,
                              backgroundPosition: "0 60%",
                            }
                          : {
                              opacity:
                                progress === 0 && frame > msToFrames(markStart, fps) ? 0.62 : 1,
                            }
                      }
                    >
                      {word}
                    </span>
                  </Fragment>
                );
              })}
            </div>
          );
        })}
      </div>
      {plainBox && texts.plain && (
        <div style={riseStyle(p(0, meaningAt), 24)}>
          <div
            style={{
              position: "absolute",
              left: plainBox.x,
              top: plainBox.y,
              width: plainBox.w,
              height: plainBox.h,
              background: colors.accent,
              borderRadius: 4,
            }}
          />
          <TextBlock t={texts.plainLabel!} color={colors.accentAlt} />
          <TextBlock t={texts.plain} color={colors.text} />
        </div>
      )}
    </AbsoluteFill>
  );
}

export const documentHighlight: ComponentDef<"document_highlight"> = { layout, View };
