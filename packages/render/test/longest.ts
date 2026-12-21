import { COMPONENT_PROPS, FLOW_ICONS, type ComponentId, type ComponentProps } from "@studio/core";

/**
 * Props for every component at the longest text and the most items its schema
 * allows, written in wide words, so layout tests cover the worst case.
 */
const WORDS = {
  latin: ["MAXIMUM", "WIDTH", "WORDS", "MOMENTUM", "WW", "HOMEWORK"],
  // Conjunct-heavy words: stacked and half forms are where Devanagari runs widest and tallest.
  devanagari: ["राष्ट्रीय", "प्रौद्योगिकी", "स्वास्थ्य", "क्षमता", "ज़्यादा", "उत्पत्ति"],
};
export type Script = keyof typeof WORDS;

export function fill(length: number, script: Script, offset = 0): string {
  const words = WORDS[script];
  let out = "";
  for (let i = offset; out.length < length; i++) out += (out ? " " : "") + words[i % words.length];
  return out.slice(0, length).trimEnd();
}

export function longestProps(script: Script): { [K in ComponentId]: ComponentProps[K] } {
  const t = (n: number, offset = 0) => fill(n, script, offset);
  const props: { [K in ComponentId]: ComponentProps[K] } = {
    chapter_title: {
      number: 10,
      title: t(48),
      years: { from: 1703, to: 1854 },
      ruler: { from: 1600, to: 2024 },
    },
    name_card: { name: t(48), role: t(64), dates: t(24) },
    typewriter_page: { text: t(140), msPerKey: 35 },
    headline_card: {
      kicker: t(24),
      headline: t(70, 1),
      subhead: t(90, 2),
      emphasis: t(70, 1).slice(0, 30).trim(),
    },
    kinetic_captions: { highlight: [t(24), t(24, 1), t(24, 2), t(24, 3), t(24, 4), t(24, 5)] },
    lower_third: { name: t(32), role: t(48, 1) },
    stat_callout: {
      value: "₹12,34,567Cr",
      label: t(60),
      delta: "+1,234.5% WWWW",
      direction: "down",
    },
    bar_chart: {
      title: t(60),
      unit: t(12, 2),
      bars: Array.from({ length: 6 }, (_, i) => ({
        label: t(18, i),
        value: 123456789.12 / (i + 1),
        highlight: i === 2,
      })),
      source: t(40, 3),
      note: t(40, 4),
    },
    line_chart: {
      title: t(60),
      unit: t(12, 1),
      xLabels: Array.from({ length: 12 }, (_, i) => t(10, i)),
      series: Array.from({ length: 3 }, (_, i) => ({
        name: t(20, i),
        values: Array.from({ length: 12 }, (_, j) => (j * 98765.4321 * (i + 1)) % 1234567),
      })),
      source: t(40, 2),
      annotation: { at: 11, text: t(32, 3) },
    },
    comparison: {
      title: t(50),
      left: { heading: t(24), points: [t(40), t(40, 1), t(40, 2), t(40, 3)] },
      right: { heading: t(24, 1), points: [t(40, 4), t(40, 5), t(40, 1), t(40, 2)] },
      verdict: t(50, 3),
    },
    bullet_list: { title: t(50), items: [t(60), t(60, 1), t(60, 2), t(60, 3), t(60, 4)] },
    quote_card: { quote: t(160), attribution: t(50, 1), source: t(40, 2) },
    code_block: {
      language: t(16),
      code: Array.from(
        { length: 12 },
        (_, i) => `${"  ".repeat(i % 3)}const value${i} = call("${"W".repeat(10)}");`,
      )
        .join("\n")
        .slice(0, 400),
      caption: t(60),
      // The 400-character cap leaves fewer than 12 lines, and a highlight must point at a real line.
      highlightLines: [1, 3, 5, 7],
      added: [2, 4],
      removed: [6, 8],
      variant: "editor",
    },
    device_mockup: {
      device: "phone",
      title: t(40),
      lines: [t(50), t(50, 1), t(50, 2), t(50, 3), t(50, 4)],
      badge: t(20),
    },
    timeline: {
      title: t(50),
      events: Array.from({ length: 5 }, (_, i) => ({ when: t(14, i), what: t(50, i + 1) })),
    },
    map_callout: { region: "world", place: t(28), note: t(50, 1) },
    source_card: { publisher: t(30), headline: t(90, 1), date: t(20, 2) },
    end_card: { cta: t(50), handle: t(30, 1), nextTease: t(70, 2) },
    flow_chain: {
      title: t(50),
      steps: Array.from({ length: 4 }, (_, i) => ({
        label: t(28, i),
        detail: t(40, i + 1),
        icon: FLOW_ICONS[i],
      })),
    },
    worked_math: {
      title: t(50),
      rows: Array.from({ length: 4 }, (_, i) => ({
        label: t(32, i),
        value: "₹1,23,45,67,890",
        op: (["+", "-", "×", "÷"] as const)[i],
      })),
      result: { label: t(32, 2), value: "₹99,99,99,99,999" },
      note: t(60, 3),
    },
    verdict_stamp: { claim: t(110), verdict: "partly_true", basis: t(90, 1) },
    document_highlight: {
      document: t(50),
      section: t(20, 1),
      excerpt: t(260, 2),
      highlight: t(260, 2).slice(60, 180).trim(),
      plain: t(90, 3),
    },
  };
  // Prove these really are inside the schema, so the test cannot drift past it.
  for (const [id, p] of Object.entries(props)) COMPONENT_PROPS[id as ComponentId].parse(p);
  return props;
}

/** Other shapes a component draws differently: the browser mockup, and one code line as long as allowed. */
export function variants(
  script: Script,
): Array<{ [K in ComponentId]: { component: K; props: ComponentProps[K] } }[ComponentId]> {
  const t = (n: number, offset = 0) => fill(n, script, offset);
  return [
    {
      component: "device_mockup",
      props: {
        device: "browser",
        title: t(40),
        lines: [t(50), t(50, 1), t(50, 2), t(50, 3), t(50, 4)],
        badge: t(20),
      },
    },
    {
      component: "code_block",
      props: {
        language: "text",
        code: `${"x".repeat(300)}\n${"a\n".repeat(10)}b`,
        caption: t(60),
        highlightLines: [],
        added: [],
        removed: [],
        variant: "editor",
      },
    },
    {
      component: "code_block",
      props: {
        language: "shell",
        code: Array.from({ length: 12 }, (_, i) =>
          i % 2 ? `PASS ${t(24, i)}` : `$ pnpm ${t(24, i)}`,
        )
          .join("\n")
          .slice(0, 400),
        caption: t(60),
        highlightLines: [2],
        added: [],
        removed: [],
        variant: "terminal",
      },
    },
    { component: "map_callout", props: { region: "india", place: t(28), note: t(50) } },
    // Fewest items: the layouts that spread items out must not leave them oversized or off-centre.
    {
      component: "flow_chain",
      props: { steps: [{ label: t(28) }, { label: t(28, 1), icon: "wallet" }] },
    },
    {
      component: "worked_math",
      props: {
        title: t(50),
        rows: [{ label: t(32), value: "₹1" }],
        result: { label: t(32, 1), value: "₹1" },
      },
    },
    { component: "verdict_stamp", props: { claim: t(110), verdict: "unproven" } },
    {
      component: "comparison",
      props: {
        left: { heading: t(24), points: [t(40)] },
        right: { heading: t(24, 1), points: [t(40, 1)] },
      },
    },
  ];
}
