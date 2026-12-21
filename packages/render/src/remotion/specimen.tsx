import { AbsoluteFill } from "remotion";
import { DesignTokens } from "@studio/core";
import { nearestWeight } from "../layout/text";

/**
 * A type specimen for one set of tokens: each role's face at its real weights,
 * the rupee sign and digits, and the Devanagari stress lines from
 * docs/research/fonts.md section 5. Rendered by the style proof so the shaping
 * the browser actually does can be checked by eye.
 */

export interface SpecimenProps extends Record<string, unknown> {
  tokens: DesignTokens;
  look: string;
}

const STRESS = [
  "अर्थव्यवस्था में ₹1,24,500 करोड़ की वृद्धि — संपूर्ण विश्लेषण",
  "राष्ट्रीय प्रौद्योगिकी संस्थान का उत्कृष्ट दृष्टिकोण: 2026",
  "ज़्यादा ख़बरें, बड़ा फ़ायदा — AI से श्रृंखला तैयार",
  "क्षत्रिय • ज्ञान • सिद्धांत • स्वतंत्रता • प्रदर्शन",
];

export function SpecimenComposition({ tokens: raw, look }: SpecimenProps) {
  const tokens = DesignTokens.parse(raw);
  const { colors, fonts } = tokens;
  const label = (text: string) => (
    <div style={{ fontFamily: fonts.mono, fontSize: 22, color: colors.muted, marginTop: 26, marginBottom: 6 }}>
      {text}
    </div>
  );
  const face = (family: string, weight: number, size: number, text: string, extra = {}) => (
    <div
      style={{
        fontFamily: `"${family}", "${fonts.devanagari}"`,
        fontWeight: nearestWeight(family, weight),
        fontSize: size,
        lineHeight: 1.5,
        color: colors.text,
        ...extra,
      }}
    >
      {text}
    </div>
  );
  const devDisplay = fonts.devanagariDisplay ?? fonts.devanagari;
  return (
    <AbsoluteFill style={{ backgroundColor: colors.background, padding: 64 }}>
      <div style={{ fontFamily: fonts.mono, fontSize: 26, color: colors.accent }}>specimen · {look}</div>
      {label(`display · ${fonts.display}`)}
      {face(fonts.display, 800, 72, "Rates cut 25 bps", { lineHeight: 1.1 })}
      {face(fonts.display, 700, 64, "₹1,24,500 · 0123456789 · 38.6%", { lineHeight: 1.2 })}
      {label(`display, tabular figures · ${fonts.display}`)}
      {face(fonts.display, 700, 64, "₹1,11,111 / ₹8,88,888", {
        lineHeight: 1.2,
        fontVariantNumeric: "tabular-nums",
      })}
      {label(`body · ${fonts.body}`)}
      {face(fonts.body, 500, 40, "Your EMI on ₹40 lakh falls by ₹1,240 a month.")}
      {fonts.serif ? label(`serif · ${fonts.serif}`) : null}
      {fonts.serif ? face(fonts.serif, 600, 48, "Page 14 of the circular, section 3(b)") : null}
      {label(`mono · ${fonts.mono}`)}
      {face(fonts.mono, 400, 36, "const emi = ₹1_240; // 0O 1lI")}
      {label(`devanagari display 700 / 800 · ${devDisplay}`)}
      {face(devDisplay, 700, 68, "ब्याज दर घटी, EMI ₹1,240 कम", { lineHeight: 1.45 })}
      {face(devDisplay, 800, 68, "राष्ट्रीय स्वास्थ्य प्रौद्योगिकी", { lineHeight: 1.45 })}
      {label(`devanagari 500 / 700 at 44 px · ${fonts.devanagari}`)}
      {STRESS.map((line, i) => (
        <div key={line}>{face(fonts.devanagari, i % 2 ? 700 : 500, 44, line)}</div>
      ))}
      {label(`devanagari, two-line caption at 700, 68 px, line height 1.5`)}
      {face(fonts.devanagari, 700, 68, `${STRESS[0]} ${STRESS[1]}`, { maxWidth: 950, lineHeight: 1.5 })}
    </AbsoluteFill>
  );
}
