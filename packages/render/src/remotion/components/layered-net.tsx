import { netRun, netTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { Rect } from "../../layout/safe-area";
import { chooseFont, type PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, Mark, nowMs, phase, playhead, Stroke, useInk } from "./ink";

type Props = ComponentProps["layered_net"];
function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens } = ctx;
  const portrait = stage.aspect === "9:16";
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const most = Math.max(...p.layers);
  const count = p.layers.length;
  const named = p.layerNames.length > 0;
  const outputs = p.outputs.length > 0;
  // Signals run left to right on a wide frame and top to bottom on a tall one.
  const area: Rect = portrait
    ? {
        x: body.x + (named ? 170 : 0),
        y: body.y,
        w: body.w - (named ? 170 : 0),
        h: body.h - (outputs ? 88 : 0),
      }
    : {
        x: body.x,
        y: body.y,
        w: body.w - (outputs ? Math.min(300, body.w * 0.2) : 0),
        h: body.h - (named ? 62 : 0),
      };
  const across = portrait ? area.w : area.h;
  const r = Math.min(
    portrait ? 46 : 48,
    (across / most) * 0.36,
    ((portrait ? area.h : area.w) / count) * 0.26,
  );
  const nodes = p.layers.map((n, l) => {
    const deep = (portrait ? area.h : area.w) - 2 * r - 16;
    const main = (portrait ? area.y : area.x) + r + 8 + (deep * l) / (count - 1);
    const pitch = Math.min(across / n, r * 4.2);
    const middle = (portrait ? area.x : area.y) + across / 2;
    return Array.from({ length: n }, (_, i) => {
      const cross = middle + (i - (n - 1) / 2) * pitch;
      return portrait ? { x: cross, y: main } : { x: main, y: cross };
    });
  });
  const pitchOf = (n: number) => Math.min(across / n, r * 4.2);
  p.layerNames.forEach((name, l) => {
    const at = nodes[l]![0]!;
    // The first name starts at the edge, so it needs room before the second one's middle.
    const pitch = (area.w - 2 * r - 16) / (count - 1);
    const w = portrait ? 150 : Math.min((pitch + r) * 0.64, 300);
    const x = portrait ? body.x : Math.max(body.x, Math.min(body.x + body.w - w, at.x - w / 2));
    texts[`layer${l}`] = boxed(
      name,
      portrait ? { x, y: at.y - 40, w, h: 80 } : { x, y: area.y + area.h + 10, w, h: 52 },
      tokens.fonts,
      {
        role: "mono",
        size: 28,
        minSize: 14,
        weight: 500,
        maxLines: 2,
        lineHeight: 1.1,
        align: portrait || at.x - w / 2 < body.x ? "left" : "center",
        keepWords: false,
      },
    );
  });
  p.outputs.forEach((name, i) => {
    const at = nodes.at(-1)![i]!;
    const pitch = pitchOf(p.outputs.length);
    texts[`out${i}`] = boxed(
      name,
      portrait
        ? { x: at.x - pitch / 2 + 3, y: at.y + r + 12, w: pitch - 6, h: 84 }
        : {
            x: at.x + r + 24,
            y: at.y - pitch / 2 + 2,
            w: body.x + body.w - at.x - r - 24,
            h: pitch - 4,
          },
      tokens.fonts,
      {
        role: "display",
        size: 44,
        minSize: 14,
        weight: 700,
        maxLines: portrait ? 3 : 2,
        lineHeight: 1.05,
        align: portrait ? "center" : "left",
        valign: portrait ? "top" : "center",
        keepWords: false,
      },
    );
  });
  return { texts, nodes, r, portrait };
}

export const layeredNet: ComponentDef<"layered_net"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, nodes, r, portrait } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const { weights, values } = netRun(props);
    const times = netTimes(props, ctx.actions ?? []);
    const { step, t } = playhead(times, nowMs(frame, ctx), props.msPerLayer);
    const go = phase(ctx, t, 0, 0.75);
    // How lit each layer is: the inputs at once, the rest as the signal reaches them.
    const reached = (l: number) =>
      l === 0
        ? enter(frame, ctx.fps, ctx.tokens.motion, 2, 250)
        : l - 1 < step
          ? 1
          : l - 1 === step
            ? Math.max(0, (go - 0.8) / 0.2)
            : 0;
    const last = values.at(-1)!;
    const best = last.indexOf(Math.max(...last));
    const done = reached(props.layers.length - 1);
    const mono = chooseFont("0", "mono", 600, ctx.tokens.fonts);
    const { motion } = ctx.tokens;
    const strength = values.map((layer) => {
      const top = Math.max(...layer.map(Math.abs), 1e-9);
      return layer.map((v) => Math.abs(v) / top);
    });
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          {weights.map((layer, l) => {
            const flows = layer.map((row) => row.map((w, i) => w * values[l]![i]!));
            const top = Math.max(...flows.flat().map(Math.abs), 1e-9);
            const drawn = enter(frame, ctx.fps, motion, l * 1.2, 80);
            return layer.map((row, to) =>
              row.map((w, i) => {
                const [a, b] = [nodes[l]![i]!, nodes[l + 1]![to]!];
                const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
                const d = portrait
                  ? `M${a.x} ${a.y}C${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}`
                  : `M${a.x} ${a.y}C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`;
                const flow = flows[to]![i]!;
                const share = Math.abs(flow) / top;
                const at = l < step ? 1 : l === step ? go : 0;
                return (
                  <g key={`${to}/${i}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke={c.muted}
                      strokeWidth={1 + Math.abs(w) * 1.4}
                      opacity={0.32 * drawn}
                      strokeDasharray={w < 0 ? "7 6" : undefined}
                    />
                    {/* As thick as what this wire really carries: its weight times its input. */}
                    {at > 0 && share > 0.06 && (
                      <Stroke
                        ink={ink}
                        d={d}
                        color={flow < 0 ? ink.alt : c.accent}
                        width={1.5 + share * 7}
                        lit={share * (at < 1 ? 1 : 0.55)}
                        offset={1 - at}
                        opacity={(0.25 + share * 0.75) * (l < step - 1 ? 0.62 : 1)}
                      />
                    )}
                  </g>
                );
              }),
            );
          })}
          {nodes.map((layer, l) =>
            layer.map((q, i) => {
              const lit = reached(l) * strength[l]![i]!;
              const v = values[l]![i]!;
              const color = v < 0 ? ink.alt : c.accent;
              const p = enter(frame, ctx.fps, motion, l * 1.2 + i * 0.25);
              const winner = done > 0 && l === nodes.length - 1 && i === best;
              const R = r * (0.7 + 0.3 * p) * (winner ? 1 + 0.12 * done : 1);
              return (
                <g key={`${l}/${i}`} opacity={p}>
                  <Halo ink={ink} x={q.x} y={q.y} r={R} color={color} power={lit * 0.9} />
                  <circle cx={q.x} cy={q.y} r={R} fill={c.background} />
                  <circle cx={q.x} cy={q.y} r={R} fill={color} opacity={lit * 0.92} />
                  <circle
                    cx={q.x}
                    cy={q.y}
                    r={R}
                    fill="none"
                    stroke={winner ? c.text : lit > 0.1 ? color : c.text}
                    strokeWidth={winner ? 6 : 3.5}
                  />
                  {reached(l) > 0.5 && R > 22 && (
                    <Mark
                      x={q.x}
                      y={q.y}
                      size={R * 0.62}
                      font={mono}
                      color={lit > 0.55 ? (v < 0 ? ink.onAlt : ink.onAccent) : c.text}
                    >
                      {v.toFixed(1).replace("-", "−").replace("−0.0", "0.0")}
                    </Mark>
                  )}
                </g>
              );
            }),
          )}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const i = Number(/\d$/.exec(key)?.[0] ?? 0);
          const out = key.startsWith("out");
          return (
            <TextBlock
              key={key}
              t={text}
              color={
                out
                  ? i === best && done > 0.5
                    ? c.accent
                    : c.muted
                  : key === "title"
                    ? c.text
                    : c.muted
              }
              style={riseStyle(enter(frame, ctx.fps, motion, out ? 4 + i * 0.4 : i), 16)}
            />
          );
        })}
      </>
    );
  },
};
