import { relaysFor, relayTimes, type ComponentProps } from "@studio/core";
import { useCurrentFrame } from "remotion";
import type { PlacedText } from "../../layout/text";
import type { ComponentDef, SceneContext } from "../component-types";
import { enter } from "../motion";
import { riseStyle, TextBlock } from "../ui";
import { boxed, Drawing, Halo, headed, mix, nowMs, Stroke, useInk } from "./ink";
import { partWords } from "./words";

type Props = ComponentProps["relay_bank"];
/** An armature takes this long to swing over. */
const SWING_MS = 110;

function layout(p: Props, ctx: SceneContext) {
  const { stage, tokens, language } = ctx;
  const portrait = stage.aspect === "9:16";
  const words = partWords(language);
  const { texts: head, body } = headed(ctx, p.title);
  const texts: Record<string, PlacedText> = { ...head };
  const total = portrait
    ? { x: body.x, y: body.y + body.h * 0.7, w: body.w, h: body.h * 0.3 - 44 }
    : { x: body.x + body.w * 0.77, y: body.y, w: body.w * 0.23, h: body.h - 44 };
  const bank = portrait
    ? { ...body, h: body.h * 0.68 }
    : { ...body, w: body.w * 0.73, h: body.h - 44 };
  const pitch = Math.min(bank.w / p.relays, 230);
  const left = bank.x + (bank.w - pitch * p.relays) / 2;
  const valueH = Math.min(54, bank.h * 0.1);
  const units = Array.from({ length: p.relays }, (_, i) => {
    const unit = { x: left + i * pitch, y: bank.y, w: pitch, h: bank.h - valueH - 8 };
    texts[`place${i}`] = boxed(
      String(2 ** (p.relays - 1 - i)),
      { x: unit.x + 4, y: unit.y + unit.h + 8, w: pitch - 8, h: valueH },
      tokens.fonts,
      { role: "mono", size: 38, minSize: 18, weight: 500, align: "center" },
    );
    return unit;
  });
  texts.total = boxed(String(2 ** p.relays - 1), { ...total, h: total.h * 0.72 }, tokens.fonts, {
    role: "display",
    size: portrait ? 200 : 220,
    minSize: 60,
    weight: 800,
    lineHeight: 1,
    align: portrait ? "center" : "right",
    valign: "bottom",
    tabular: true,
  });
  texts.binary = boxed(
    "0".repeat(p.relays),
    { ...total, y: total.y + total.h * 0.74, h: total.h * 0.26 },
    tokens.fonts,
    {
      role: "mono",
      size: 46,
      minSize: 20,
      weight: 600,
      align: portrait ? "center" : "right",
      valign: "top",
    },
  );
  texts.tag = boxed(
    words.illustration,
    { x: body.x, y: body.y + body.h - 36, w: body.w * 0.5, h: 36 },
    tokens.fonts,
    { role: "mono", size: 26, minSize: 16, weight: 500 },
  );
  return { texts, units };
}

export const relayBank: ComponentDef<"relay_bank"> = {
  layout,
  View({ props, ctx }) {
    const frame = useCurrentFrame();
    const { texts, units } = layout(props, ctx);
    const ink = useInk(ctx.tokens);
    const { c } = ink;
    const ms = nowMs(frame, ctx);
    const times = relayTimes(props, ctx.actions ?? []);
    const step = times.findLastIndex((at) => at <= ms);
    const value = props.from + props.add * (step + 1);
    const now = relaysFor(props, value);
    const before = relaysFor(props, step < 0 ? props.from : value - props.add);
    const swing = step < 0 ? 1 : Math.min(1, (ms - times[step]!) / SWING_MS);
    const { motion } = ctx.tokens;
    const busY = units[0]!.y + 16;
    return (
      <>
        <Drawing stage={ctx.stage} ink={ink}>
          <Stroke
            ink={ink}
            d={`M${units[0]!.x} ${busY}H${units.at(-1)!.x + units.at(-1)!.w}`}
            color={c.muted}
            width={7}
            lit={0}
            offset={1 - enter(frame, ctx.fps, motion)}
          />
          {units.map((u, i) => {
            const flips = now[i] !== before[i];
            const pull = mix(before[i] ? 1 : 0, now[i] ? 1 : 0, swing);
            const on = pull > 0.5;
            const x = u.x + u.w / 2;
            const w = Math.min(u.w * 0.62, 118);
            // Bus, coil, armature, contact, lamp: top to bottom.
            const coil = { y: busY + u.h * 0.09, h: u.h * 0.3 };
            const armY = coil.y + coil.h + u.h * 0.05;
            const drop = mix(17, 3, pull);
            const contactY = armY + u.h * 0.115;
            const lampR = Math.min(u.w * 0.3, u.h * 0.13);
            const lampY = u.y + u.h - lampR * 1.5;
            const color = on ? c.accent : c.muted;
            const spark = flips && swing < 1;
            const [hx, hy] = [x - w * 0.62, armY];
            const angle = (drop * Math.PI) / 180;
            const reach = w * 1.18;
            const tip = { x: hx + reach * Math.cos(angle), y: hy + reach * Math.sin(angle) };
            const wind = 9;
            return (
              <g key={i} opacity={enter(frame, ctx.fps, motion, i * 0.6)}>
                <Stroke
                  ink={ink}
                  d={`M${x} ${busY}V${coil.y}`}
                  color={color}
                  width={5}
                  lit={on ? 0.7 : 0}
                />
                <rect
                  x={x - w * 0.13}
                  y={coil.y - 6}
                  width={w * 0.26}
                  height={coil.h + 16}
                  fill={c.surface}
                  stroke={c.text}
                  strokeWidth={3}
                />
                <rect x={x - w / 2} y={coil.y} width={w} height={coil.h} rx={6} fill={c.surface} />
                <rect
                  x={x - w / 2}
                  y={coil.y}
                  width={w}
                  height={coil.h}
                  rx={6}
                  fill={ink.tone(on ? "accent" : "muted", on ? 3 : 1)}
                  stroke={c.text}
                  strokeWidth={3}
                />
                {Array.from({ length: wind }, (_, k) => {
                  const y = coil.y + ((k + 0.5) * coil.h) / wind;
                  return (
                    <path
                      key={k}
                      d={`M${x - w / 2 - 5} ${y + 4}Q${x} ${y + 9} ${x + w / 2 + 5} ${y - 4}`}
                      fill="none"
                      stroke={on ? c.accent : c.text}
                      strokeWidth={3.4}
                    />
                  );
                })}
                <Stroke
                  ink={ink}
                  d={`M${tip.x} ${contactY + 14}V${lampY - lampR - 30}Q${tip.x} ${lampY - lampR - 12} ${(tip.x + x) / 2} ${lampY - lampR - 12}T${x} ${lampY - lampR}`}
                  color={color}
                  width={5}
                  lit={on ? 0.7 : 0}
                />
                <path
                  d={`M${hx} ${hy}L${tip.x} ${tip.y}`}
                  stroke={c.text}
                  strokeWidth={11}
                  strokeLinecap="round"
                />
                <circle cx={hx} cy={hy} r={8} fill={c.background} stroke={c.text} strokeWidth={4} />
                <circle cx={tip.x} cy={tip.y + (on ? -9 : 9)} r={7} fill={color} />
                <path
                  d={`M${tip.x - 17} ${contactY + 12}h34`}
                  stroke={c.text}
                  strokeWidth={7}
                  strokeLinecap="round"
                />
                {spark &&
                  [0, 1, 2, 3, 4].map((k) => {
                    const a = (k * 1.26 + i) % 6.28;
                    return (
                      <path
                        key={k}
                        d={`M${tip.x + Math.cos(a) * 12} ${contactY + Math.sin(a) * 12}L${tip.x + Math.cos(a) * 34} ${contactY + Math.sin(a) * 34}`}
                        stroke={ink.alt}
                        strokeWidth={4}
                        strokeLinecap="round"
                      />
                    );
                  })}
                {on && <Halo ink={ink} x={x} y={lampY} r={lampR} color={c.accent} power={pull} />}
                <circle
                  cx={x}
                  cy={lampY}
                  r={lampR}
                  fill={on ? c.accent : c.surface}
                  stroke={c.text}
                  strokeWidth={4}
                />
                <path
                  d={`M${x - lampR * 0.4} ${lampY + lampR * 0.35}l${lampR * 0.2} ${-lampR * 0.7}l${lampR * 0.2} ${lampR * 0.5}l${lampR * 0.2} ${-lampR * 0.5}l${lampR * 0.2} ${lampR * 0.7}`}
                  fill="none"
                  stroke={on ? ink.onAccent : c.muted}
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
        </Drawing>
        {Object.entries(texts).map(([key, text]) => {
          const i = Number(/\d$/.exec(key)?.[0] ?? -1);
          return (
            <TextBlock
              key={key}
              t={text}
              lines={
                key === "total"
                  ? [String(value)]
                  : key === "binary"
                    ? [now.map(Number).join("")]
                    : undefined
              }
              color={
                key === "total" || (i >= 0 && now[i])
                  ? c.accent
                  : key === "binary" || key === "title"
                    ? c.text
                    : c.muted
              }
              style={riseStyle(enter(frame, ctx.fps, motion, Math.max(0, i) * 0.6), 20)}
            />
          );
        })}
      </>
    );
  },
};
