import { useMemo } from "react";
import {
  boardTimes,
  GO_LETTERS,
  playMoves,
  type ComponentProps,
  type Piece,
  type PieceKind,
} from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { luminance, riseStyle, TextBlock } from "../ui";
import {
  boxed,
  Drawing,
  Halo,
  headed,
  Mark,
  mix,
  nowMs,
  phase,
  playhead,
  useInk,
  type Ink,
} from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["board"];
/** A piece is on its new square this long after its cue. */
const SLIDE_MS = 300;

/** Turned chess pieces, each in a 100 by 100 box standing on its lower edge. */
const CHESSMEN: Partial<Record<PieceKind, { body: string; line?: string }>> = {
  p: {
    body: "M50 18a14 14 0 0 1 9.5 24.3h6v7h-7c1 14 6 22 14 29v11h-45v-11c8-7 13-15 14-29h-7v-7h6a14 14 0 0 1 9.5-24.3Z",
    line: "M30 79h40",
  },
  r: {
    body: "M28 14h10v9h7v-9h10v9h7v-9h10v20l-9 8v30l8 6v14h-42v-14l8-6v-30l-9-8Z",
    line: "M30 34h40M37 42h26M37 71h26M30 79h40",
  },
  b: {
    body: "M50 8a6 6 0 0 1 4 10.5c12 8 17 19 14 30c-1 5-4 9-8 12h5v7h-7c1 5 4 8 10 11v12h-36v-12c6-3 9-6 10-11h-7v-7h5c-4-3-7-7-8-12c-3-11 2-22 14-30a6 6 0 0 1 4-10.5Z",
    line: "M57 27L47 42M40 60.500h20M33 79h34",
  },
  n: {
    body: "M34 92h40c2-26 1-48-12-62c-5-5-11-8-17-9l-3-9-6 10c-8 6-12 15-17 27c-2 5 1 10 6 11c5 1 9-3 13-6c4-1 8-2 10-4c2 10-12 17-14 30Z",
    line: "M36 80h37M52 29c9 9 12 22 11 38M40 33l-4 3",
  },
  q: {
    body: "M18 30l14 22 2-30 12 27 4-33 4 33 12-27 2 30 14-22-9 44 4 5v13h-54v-13l4-5Z",
    line: "M28 73c14-5 30-5 44 0M24 80h52",
  },
  k: {
    body: "M46 6h8v8h8v8h-8v9c16-8 30 1 26 17c-2 9-8 15-11 24l5 6v14h-48v-14l5-6c-3-9-9-15-11-24c-4-16 10-25 26-17v-9h-8v-8h8Z",
    line: "M50 31v36M32 71c11-5 25-5 36 0M27 79h46",
  },
};

function Man({ piece, x, y, s, ink }: { piece: Piece; x: number; y: number; s: number; ink: Ink }) {
  const { c } = ink;
  // Pieces keep their own light and dark whichever way round the look's ground is.
  const [light, dark] =
    luminance(c.text) > luminance(c.background) ? [c.text, c.background] : [c.surface, c.text];
  const [fill, line] = piece.side === "w" ? [light, dark] : [dark, light];
  const edge =
    piece.side === "w" ? dark : ink.hand === "print" || ink.hand === "flat" ? dark : light;
  const man = CHESSMEN[piece.kind];
  if (man)
    return (
      <g
        transform={`translate(${x - s * 0.46} ${y - s * 0.48}) scale(${s * 0.0092})`}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {/* A rim of the other tone outside the shape, so a piece reads on squares of either tone. */}
        <path d={man.body} fill="none" stroke={line} strokeWidth={7} />
        <path
          d={man.body}
          fill={fill}
          stroke={piece.side === "w" ? dark : fill}
          strokeWidth={2.5}
        />
        <path d={man.line} fill="none" stroke={line} strokeWidth={3.5} />
      </g>
    );
  const r = s * (piece.kind === "stone" ? 0.475 : 0.4);
  return (
    <g>
      <circle cx={x + r * 0.08} cy={y + r * 0.14} r={r} fill="#000000" opacity={0.3} />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={fill}
        stroke={piece.kind === "stone" ? edge : line}
        strokeWidth={Math.max(2, r * 0.07)}
      />
      {piece.kind === "stone" ? (
        ink.hand === "print" ? (
          <path
            d={[0.72, 0.52, 0.32]
              .map(
                (k) =>
                  `M${x - r * k} ${y - r * 0.2 * k}A${r * k} ${r * k} 0 0 1 ${x + r * 0.1} ${y - r * k}`,
              )
              .join("")}
            fill="none"
            stroke={line}
            strokeWidth={1.4}
            opacity={0.6}
          />
        ) : (
          [0.42, 0.28, 0.14].map((k) => (
            <circle
              key={k}
              cx={x - r * 0.3}
              cy={y - r * 0.34}
              r={r * k}
              fill="#FFFFFF"
              opacity={piece.side === "b" ? 0.1 : 0.35}
            />
          ))
        )
      ) : (
        <>
          {[0.76, 0.56].map((k) => (
            <circle
              key={k}
              cx={x}
              cy={y}
              r={r * k}
              fill="none"
              stroke={line}
              strokeWidth={2.2}
              opacity={0.75}
            />
          ))}
          {Array.from({ length: 24 }, (_, i) => {
            const a = (i * Math.PI) / 12;
            return (
              <path
                key={i}
                d={`M${x + Math.cos(a) * r * 0.82} ${y + Math.sin(a) * r * 0.82}L${x + Math.cos(a) * r * 0.95} ${y + Math.sin(a) * r * 0.95}`}
                stroke={line}
                strokeWidth={2}
                opacity={0.6}
              />
            );
          })}
          {piece.kind === "crowned" && (
            <path
              transform={`translate(${x} ${y}) scale(${r / 50})`}
              d="M-20 14l-5 -30 13 12 12 -18 12 18 13 -12 -5 30Z"
              fill={c.accent}
              stroke={line}
              strokeWidth={3}
              strokeLinejoin="round"
            />
          )}
        </>
      )}
    </g>
  );
}

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const side = portrait ? Math.min(body.w, body.h * 0.7) : Math.min(body.h, body.w * 0.55);
  // On a wide frame the board and its panel are centred together, as one group.
  const panelW = Math.min(body.w - side - 90, 660);
  const board: Rect = {
    x: body.x + (body.w - side - (portrait ? 0 : 90 + panelW)) / 2,
    y: body.y + (portrait ? 0 : (body.h - side) / 2),
    w: side,
    h: side,
  };
  const panel: Rect = portrait
    ? { x: body.x, y: board.y + side + 24, w: body.w, h: body.h - side - 24 }
    : { x: board.x + side + 90, y: body.y, w: panelW, h: body.h };
  const col = portrait ? panel.w / 2 - 16 : panel.w;
  const players = [
    { key: "black", name: p.players?.black ?? words.black },
    { key: "white", name: p.players?.white ?? words.white },
  ].map(({ key, name }, i) => {
    const h = portrait ? panel.h * 0.42 : Math.min(110, panel.h * 0.17);
    const row = portrait
      ? { x: panel.x, y: panel.y + i * panel.h * 0.5, w: col, h }
      : { x: panel.x, y: panel.y + i * (h + 14), w: col, h };
    texts[key] = boxed(name, { ...row, x: row.x + 74, w: row.w - 74, h: h * 0.62 }, tokens.fonts, {
      role: "body",
      size: 42,
      minSize: 18,
      weight: 700,
      valign: "bottom",
      keepWords: false,
      maxLines: 2,
      lineHeight: 1.05,
    });
    texts[`${key}Lost`] = boxed(
      `${words.captured} 000`,
      { x: row.x + 74, y: row.y + h * 0.64, w: row.w - 74, h: h * 0.36 },
      tokens.fonts,
      { role: "mono", size: 26, minSize: 14, weight: 500, valign: "top" },
    );
    return row;
  });
  const now: Rect = portrait
    ? { x: panel.x + col + 32, y: panel.y, w: col, h: panel.h }
    : { x: panel.x, y: panel.y + panel.h * 0.42, w: panel.w, h: panel.h * 0.58 };
  texts.count = boxed(`${words.move} 00`, { ...now, h: now.h * 0.2 }, tokens.fonts, {
    role: "mono",
    size: 36,
    minSize: 18,
    weight: 600,
    valign: "bottom",
  });
  const longest = p.moves.reduce((a, b) => (b.length > a.length ? b : a));
  texts.move = boxed(
    moveText(p, longest),
    { ...now, y: now.y + now.h * 0.21, h: now.h * 0.43 },
    tokens.fonts,
    {
      role: "display",
      size: portrait ? 104 : 150,
      minSize: 26,
      weight: 800,
      lineHeight: 1,
      keepWords: false,
    },
  );
  if (p.mark)
    texts.mark = boxed(
      p.mark.label,
      { x: now.x + 22, y: now.y + now.h * 0.7, w: now.w - 44, h: now.h * 0.28 },
      tokens.fonts,
      { role: "display", size: 54, minSize: 20, weight: 700, maxLines: 2, lineHeight: 1.05 },
    );
  return { texts, board, players };
}
const moveText = (p: Props, move: string) =>
  p.game === "chess"
    ? move.replace(
        /^(..)(..)(.?)$/,
        (_, a: string, b: string, q: string) => `${a} ${b}${q && ` ${q}`}`,
      )
    : p.game === "go"
      ? move.toUpperCase()
      : move;

export const board: ComponentDef<"board"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, board: box, players } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const words = partWords(ctx.language);
    const onDark = luminance(c.text) > luminance(c.background);
    const positions = useMemo(() => playMoves(props), [props]);
    const times = boardTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), SLIDE_MS);
    const position = positions[step + 1]!;
    const last = position.last;
    const go = props.game === "go";
    const n = go ? props.size : 8;
    const pad = go ? box.w / (n + 1.2) : box.w * 0.045;
    const s = go ? (box.w - 2 * pad) / (n - 1) : (box.w - 2 * pad) / 8;
    const at = (point: number) => ({
      x: box.x + pad + ((point % n) + (go ? 0 : 0.5)) * s,
      y: box.y + pad + (Math.floor(point / n) + (go ? 0 : 0.5)) * s,
    });
    const slide = phase(ctx, t, 0, 1);
    const { motion } = ctx.tokens;
    const seen = enter(frame, ctx.fps, motion);
    const mono = chooseFont("A", "mono", 500, ctx.tokens.fonts);
    const stars = n === 19 ? [3, 9, 15] : n === 13 ? [3, 6, 9] : [2, 4, 6];
    const marked =
      props.mark && step + 1 >= props.mark.move ? positions[props.mark.move]!.last! : undefined;
    // The ring follows the marked piece, and stays where it was if the piece is taken.
    const ringed =
      marked && (position.pieces.find((q) => q.id === marked.id)?.at ?? marked.path.at(-1)!);
    const ringAge = props.mark ? (nowMs(frame, ctx) - times[props.mark.move - 1]!) / 1000 : 0;
    const where = (piece: Piece) => {
      if (piece.id !== last?.id || go || t >= 1) return at(piece.at);
      const path = last.path;
      const leg = slide * (path.length - 1);
      const i = Math.min(path.length - 2, Math.floor(leg));
      const [a, b] = [at(path[i]!), at(path[i + 1]!)];
      return { x: mix(a.x, b.x, leg - i), y: mix(a.y, b.y, leg - i) };
    };
    // The moving piece is drawn last, so it passes over the others.
    const order = [...position.pieces].sort(
      (a, b) => Number(a.id === last?.id) - Number(b.id === last?.id),
    );
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink} style={{ opacity: Math.min(1, seen * 1.6) }}>
          <rect
            x={box.x + 8}
            y={box.y + 12}
            width={box.w}
            height={box.h}
            fill="#000000"
            opacity={0.2}
          />
          <rect
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            fill={c.surface}
            stroke={c.text}
            strokeWidth={5}
          />
          {go ? (
            <>
              <rect
                x={box.x}
                y={box.y}
                width={box.w}
                height={box.h}
                fill={ink.tone("alt", 1)}
                opacity={ink.hand === "print" ? 0.45 : 1}
              />
              <path
                d={Array.from({ length: n }, (_, i) => {
                  const [a, span] = [pad + i * s, box.w - 2 * pad];
                  return `M${box.x + pad} ${box.y + a}h${span}M${box.x + a} ${box.y + pad}v${span}`;
                }).join("")}
                stroke={c.text}
                strokeWidth={n === 19 ? 1.8 : 2.4}
                opacity={0.8}
              />
              {stars.flatMap((i) =>
                stars.map((j) => (
                  <circle
                    key={`${i}/${j}`}
                    cx={box.x + pad + i * s}
                    cy={box.y + pad + j * s}
                    r={s * 0.11}
                    fill={c.text}
                  />
                )),
              )}
            </>
          ) : (
            Array.from({ length: 64 }, (_, i) => {
              const q = at(i);
              const touched = last?.path.includes(i);
              // The shade is darker than a light ground and lighter than a dark one; a1 is always dark.
              const shaded = (i + Math.floor(i / 8)) % 2 === (onDark ? 0 : 1);
              return (
                <g key={i}>
                  {shaded && (
                    <rect
                      x={q.x - s / 2}
                      y={q.y - s / 2}
                      width={s}
                      height={s}
                      fill={ink.tone("muted", 3)}
                    />
                  )}
                  {touched && (
                    <rect
                      x={q.x - s / 2}
                      y={q.y - s / 2}
                      width={s}
                      height={s}
                      fill={c.accent}
                      opacity={0.42}
                    />
                  )}
                </g>
              );
            })
          )}
          {!go && (
            <rect
              x={box.x + pad}
              y={box.y + pad}
              width={s * 8}
              height={s * 8}
              fill="none"
              stroke={c.text}
              strokeWidth={2.5}
            />
          )}
          {props.game !== "checkers" &&
            pad > 20 &&
            Array.from({ length: n }, (_, i) => (
              <g key={i}>
                <Mark
                  x={at(i).x}
                  y={box.y + box.h - pad * (go ? 0.3 : 0.5)}
                  size={pad * (go ? 0.38 : 0.62)}
                  font={mono}
                  color={c.muted}
                >
                  {go ? GO_LETTERS[i]! : "abcdefgh"[i]!}
                </Mark>
                <Mark
                  x={box.x + pad * (go ? 0.3 : 0.5)}
                  y={at(i * n).y}
                  size={pad * (go ? 0.38 : 0.62)}
                  font={mono}
                  color={c.muted}
                >
                  {String(n - i)}
                </Mark>
              </g>
            ))}
          {last &&
            slide < 1 &&
            last.taken.map((piece) => {
              const q = at(piece.at);
              return (
                <g key={piece.id} opacity={1 - slide}>
                  <Man piece={piece} {...q} s={s * (1 - slide * 0.3)} ink={ink} />
                </g>
              );
            })}
          {order.map((piece) => {
            const q = where(piece);
            const live = piece.id === last?.id && t < 1;
            const lift = live
              ? go
                ? 1 + (1 - slide) * 0.55
                : 1 + Math.sin(slide * Math.PI) * 0.14
              : 1;
            return (
              <g key={piece.id} opacity={live && go ? Math.min(1, slide * 2.4) : 1}>
                <Man piece={piece} {...q} s={s * lift} ink={ink} />
              </g>
            );
          })}
          {go && last?.path[0] !== undefined && t >= 1 && ringed !== last.path[0] && (
            <circle
              {...{ cx: at(last.path[0]).x, cy: at(last.path[0]).y }}
              r={s * 0.17}
              fill={c.accent}
            />
          )}
          {ringed !== undefined && (
            <g>
              <Halo
                ink={ink}
                {...at(ringed)}
                r={s * 0.55}
                color={c.accent}
                power={Math.min(1, ringAge * 2)}
              />
              {[0, 0.5].map((k) => {
                const age = ringAge - k;
                return (
                  age > 0 &&
                  age < 1.4 && (
                    <circle
                      key={k}
                      cx={at(ringed).x}
                      cy={at(ringed).y}
                      r={s * (0.55 + age * 1.5)}
                      fill="none"
                      stroke={c.accent}
                      strokeWidth={5 * (1 - age / 1.4)}
                    />
                  )
                );
              })}
              <circle
                cx={at(ringed).x}
                cy={at(ringed).y}
                r={s * 0.56}
                fill="none"
                stroke={c.accent}
                strokeWidth={Math.max(4, s * 0.09)}
              />
            </g>
          )}
          {players.map((row, i) => {
            const turn = position.turn === (i ? "w" : "b");
            const y = row.y + row.h * 0.45;
            return (
              <g key={i}>
                {turn && (
                  <circle
                    cx={row.x + 32}
                    cy={y}
                    r={34}
                    fill="none"
                    stroke={c.accent}
                    strokeWidth={5}
                  />
                )}
                <Man
                  piece={{ id: -1, side: i ? "w" : "b", kind: "stone", at: 0 }}
                  x={row.x + 32}
                  y={y}
                  s={52}
                  ink={ink}
                />
              </g>
            );
          })}
          {texts.mark && ringed !== undefined && (
            <rect
              x={texts.mark.rect.x - 22}
              y={texts.mark.rect.y - 10}
              width={(texts.mark.width + 44) * phase(ctx, Math.min(1, ringAge / 0.5), 0, 1)}
              height={texts.mark.rect.h + 20}
              fill={c.accent}
            />
          )}
        </Drawing>
        {Object.entries(texts).map(([key, text], i) => {
          if (key === "mark" && (ringed === undefined || ringAge < 0.2)) return null;
          if (key === "move" && step < 0) return null;
          const lost =
            key === "blackLost" ? position.lost.w : key === "whiteLost" ? position.lost.b : 0;
          const lines =
            key === "count"
              ? [`${words.move} ${step + 1}`]
              : key === "move"
                ? text.lines.length === 1
                  ? [moveText(props, props.moves[step]!)]
                  : undefined
                : key.endsWith("Lost")
                  ? [`${words.captured} ${lost}`]
                  : undefined;
          return (
            <TextBlock
              key={key}
              t={text}
              lines={lines}
              color={
                key === "mark"
                  ? ink.onAccent
                  : key === "count" || key.endsWith("Lost")
                    ? c.muted
                    : key === "move"
                      ? c.accent
                      : c.text
              }
              style={
                key === "mark"
                  ? undefined
                  : riseStyle(enter(frame, ctx.fps, motion, Math.min(i, 5)), 18)
              }
            />
          );
        })}
      </>
    );
  },
};
