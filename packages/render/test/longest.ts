import {
  COMPONENT_PROPS,
  FLOW_ICONS,
  type ComponentId,
  type ComponentInput,
  type ComponentProps,
} from "@studio/core";
import type { FILM_ENGLISH } from "../src/samples-film";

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

type Fill = (length: number, offset?: number) => string;
/** A name of its own for each item, as long as allowed. */
const own = (t: Fill, n: number, i: number) => `${i}${t(n - 1, i)}`;
type FilmId = keyof typeof FILM_ENGLISH;
const parse = <K extends ComponentId>(id: K, props: ComponentInput[K]) =>
  COMPONENT_PROPS[id].parse(props) as ComponentProps[K];

/** The illustrated film parts at their longest text and most items. */
function longestFilmProps(t: Fill): { [K in FilmId]: ComponentProps[K] } {
  const names = Array.from({ length: 6 }, (_, i) => own(t, 12, i));
  const map = Array.from({ length: 14 }, (_, r) =>
    Array.from({ length: 24 }, (_, c) =>
      r === 0 && c === 0
        ? "S"
        : r === 13 && c === 23
          ? "G"
          : r % 2 && c !== (r % 4 === 1 ? 23 : 0)
            ? "#"
            : ".",
    ).join(""),
  );
  // One long way round, so the search opens as many cells as a map allows.
  map[13] = ".".repeat(23) + "G";
  return {
    portrait_initials: parse("portrait_initials", {
      people: [0, 1, 2, 3].map((i) => ({ name: t(40, i), dates: t(20, i), role: t(40, i + 1) })),
    }),
    script_scroll: parse("script_scroll", {
      title: t(72),
      lines: Array.from({ length: 40 }, (_, i) => ({ heading: t(60, i), text: t(400, i) })),
    }),
    press_clipping: parse("press_clipping", {
      dateline: t(28),
      headline: t(80),
      deck: t(100, 1),
      mark: t(80).slice(8, 40).trim(),
    }),
    year_rewind: parse("year_rewind", { from: 2999, to: 1000 }),
    odometer: parse("odometer", {
      label: t(60),
      value: 1234567.891,
      decimals: 3,
      prefix: "WWW",
      unit: t(20),
      grouping: "indian",
    }),
    flash_montage: parse("flash_montage", {
      flashes: Array.from({ length: 16 }, () => ({ sceneId: "S901", frame: 0, year: t(16) })),
      title: t(48),
    }),
    credits_roll: parse("credits_roll", {
      title: t(60),
      sections: [
        {
          heading: t(48),
          rows: Array.from({ length: 12 }, (_, i) => ({ name: t(120, i), detail: t(80, i) })),
        },
      ],
      closing: t(80),
    }),
    code_scroll: parse("code_scroll", {
      files: [{ path: "w".repeat(100), code: `const x = "${"W".repeat(200)}";\n`.repeat(90) }],
    }),
    waveform_reveal: parse("waveform_reveal", { levels: Array<number>(60).fill(1), word: t(24) }),
    tape_machine: parse("tape_machine", {
      title: t(50),
      tape: "W".repeat(24),
      start: "WWW0",
      halt: "WWWWW",
      rules: Array.from({ length: 8 }, (_, i) => ({
        state: `WWW${i}`,
        read: "W",
        write: "M",
        move: "R" as const,
        next: i === 7 ? "WWWWW" : `WWW${i + 1}`,
      })),
    }),
    state_machine: parse("state_machine", {
      title: t(50),
      states: names,
      transitions: [
        ...names.map((from, i) => ({ from, on: t(8, i), to: names[(i + 1) % 6]! })),
        { from: names[0]!, on: "WWWWWWWW", to: names[0]! },
        { from: names[3]!, on: "WWWWWWWW", to: names[3]! },
        { from: names[1]!, on: "WWWWWWWW", to: names[4]! },
      ],
      start: names[0]!,
      accept: [names[2]!],
      inputs: Array.from({ length: 12 }, (_, i) => t(8, i % 6)),
    }),
    gear_train: parse("gear_train", {
      title: t(50),
      gears: [60, 8, 60, 24, 60].map((teeth, i) => ({ teeth, label: t(20, i) })),
      steps: 20,
      teethPerStep: 30,
    }),
    relay_bank: parse("relay_bank", { title: t(50), relays: 8, from: 200, steps: 24 }),
    neuron: parse("neuron", {
      title: t(50),
      inputs: [3, -3, 3, -3].map((weight, i) => ({ label: t(16, i), weight })),
      threshold: -9,
      output: t(16),
      cases: Array.from(
        { length: 8 },
        (_, i) => [1, (i & 1) as 0 | 1, 1, ((i >> 1) & 1) as 0 | 1] as (0 | 1)[],
      ),
    }),
    perceptron: parse("perceptron", {
      title: t(50),
      classes: [t(18), t(18, 1)],
      points: Array.from({ length: 30 }, (_, i) => ({
        x: Math.round(Math.cos(i * 2.4) * (i / 30) * 100) / 100,
        y: Math.round(Math.sin(i * 2.4) * (i / 30) * 100) / 100,
        label: (i % 2) as 0 | 1,
      })),
      tries: 40,
    }),
    layered_net: parse("layered_net", {
      title: t(50),
      layers: [8, 8, 8, 8, 8],
      layerNames: [0, 1, 2, 3, 4].map((i) => t(16, i)),
      outputs: Array.from({ length: 8 }, (_, i) => t(14, i)),
      inputs: Array<number>(8).fill(1),
    }),
    graph_search: parse("graph_search", { title: t(50), map }),
    board: parse("board", {
      title: t(50),
      game: "go",
      moves: ["Q16", "D4", "T19"],
      players: { black: t(20), white: t(20, 1) },
      mark: { move: 1, label: t(24) },
      msPerMove: 400,
    }),
    attention_arcs: parse("attention_arcs", {
      title: t(50),
      words: Array.from({ length: 10 }, (_, i) => t(6, i)),
      queries: [{ word: 0, weights: Array<number>(10).fill(0.1) }],
    }),
    token_stream: parse("token_stream", {
      title: t(50),
      prompt: t(80),
      steps: Array.from({ length: 6 }, () => ({
        candidates: [0, 1, 2, 3, 4].map((i) => ({ word: own(t, 14, i), p: 0.199 })),
        chosen: own(t, 14, 2),
      })),
    }),
    chat_window: parse("chat_window", {
      title: t(32),
      people: { person: t(16), machine: t(16, 1) },
      messages: [0, 1, 2, 3, 4].map((i) => ({
        from: i % 2 ? ("machine" as const) : ("person" as const),
        text: t(64, i),
      })),
    }),
    bar_race: parse("bar_race", {
      title: t(60),
      unit: t(16),
      years: Array.from({ length: 16 }, (_, i) => 1990 + i),
      series: Array.from({ length: 7 }, (_, i) => ({
        name: own(t, 18, i),
        values: Array.from({ length: 16 }, (_, y) => 123456789012.25 / (((i + y) % 7) + 1)).map(
          (v) => Math.round(v * 100) / 100,
        ),
      })),
      source: t(40),
    }),
  };
}

/** Shapes the film parts draw differently: other games, few items, and the fewest words. */
function filmVariants(t: Fill): ReturnType<typeof variants> {
  const two = Array.from({ length: 2 }, (_, i) => ({ name: t(40, i), dates: t(20), role: t(40) }));
  return [
    { component: "portrait_initials", props: { people: two } },
    {
      component: "board",
      props: parse("board", {
        title: t(50),
        game: "chess",
        moves: ["e2e4", "e7e5"],
        players: { black: t(20), white: t(20, 1) },
        mark: { move: 2, label: t(24) },
      }),
    },
    {
      component: "board",
      props: parse("board", { game: "checkers", moves: ["1x17"], position: "B:W6,14:BK1" }),
    },
    {
      component: "attention_arcs",
      props: parse("attention_arcs", {
        words: [t(12), t(12, 1), t(12, 2), t(12, 3), t(12, 4)],
        queries: [{ word: 2, weights: [0, 0, 1, 0, 0] }],
      }),
    },
    {
      component: "neuron",
      props: parse("neuron", {
        inputs: [{ label: t(16) }, { label: t(16, 1) }],
        threshold: 1,
        output: t(16),
        cases: [[1, 0]],
      }),
    },
    {
      component: "chat_window",
      props: parse("chat_window", {
        title: t(32),
        people: { person: t(16), machine: t(16, 1) },
        messages: [{ from: "person", text: "W".repeat(120) }],
      }),
    },
    {
      component: "bar_race",
      props: parse("bar_race", {
        title: t(60),
        years: [1990, 1991],
        series: [
          { name: t(18), values: [1, 2] },
          { name: t(18, 1), values: [2, 1] },
        ],
      }),
    },
  ];
}

export function longestProps(script: Script): { [K in ComponentId]: ComponentProps[K] } {
  const t = (n: number, offset = 0) => fill(n, script, offset);
  const props: { [K in ComponentId]: ComponentProps[K] } = {
    ...longestFilmProps(t),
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
    ...filmVariants(t),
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
