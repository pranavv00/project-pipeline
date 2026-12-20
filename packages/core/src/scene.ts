import { z } from "zod";
import { COMPONENT_IDS, ComponentId } from "./components";
import type { Script } from "./script";
import { words } from "./text";

/**
 * The scene JSON the scene planner writes and the renderer draws.
 *
 * The planner picks a component for each stretch of narration and fills its
 * props. It cannot invent a layout: a scene names one of the 15 components
 * below, the style says which of them it may use, and the props must pass the
 * component's schema. The length limits are what keeps text from overflowing.
 */

const text = (max: number) => z.string().trim().min(1).max(max);

export const COMPONENT_PROPS = {
  /** A full-screen headline with an optional kicker above and subhead below. */
  headline_card: z.strictObject({
    kicker: text(24).optional(),
    headline: text(70),
    subhead: text(90).optional(),
  }),
  /** The narration itself as the visual, set large and animated word by word. */
  kinetic_captions: z.strictObject({
    /** Words from the line to set in the accent colour. */
    highlight: z.array(text(24)).max(6).default([]),
  }),
  /** A name strip for a person or company, over the brand background. */
  lower_third: z.strictObject({
    name: text(32),
    role: text(48).optional(),
  }),
  /** One big number with its label. */
  stat_callout: z.strictObject({
    value: text(12),
    label: text(60),
    delta: text(16).optional(),
    direction: z.enum(["up", "down", "flat"]).optional(),
  }),
  bar_chart: z.strictObject({
    title: text(60),
    unit: text(12).optional(),
    bars: z
      .array(
        z.strictObject({
          label: text(18),
          value: z.number(),
          highlight: z.boolean().default(false),
        }),
      )
      .min(2)
      .max(6)
      .refine(
        (bars) => new Set(bars.map((bar) => bar.label.toLowerCase())).size === bars.length,
        "every bar needs its own label",
      )
      // All zero leaves nothing to scale the bars against.
      .refine((bars) => bars.some((bar) => bar.value !== 0), "at least one bar must be non-zero"),
    source: text(40).optional(),
  }),
  line_chart: z
    .strictObject({
      title: text(60),
      unit: text(12).optional(),
      xLabels: z.array(text(10)).min(2).max(12),
      series: z
        .array(z.strictObject({ name: text(20), values: z.array(z.number()).min(2).max(12) }))
        .min(1)
        .max(3),
      source: text(40).optional(),
    })
    .refine((chart) => chart.series.every((s) => s.values.length === chart.xLabels.length), {
      message: "every series needs one value per x label",
    }),
  /** Two columns set against each other. */
  comparison: z.strictObject({
    title: text(50).optional(),
    left: z.strictObject({ heading: text(24), points: z.array(text(40)).min(1).max(4) }),
    right: z.strictObject({ heading: text(24), points: z.array(text(40)).min(1).max(4) }),
    verdict: text(50).optional(),
  }),
  bullet_list: z.strictObject({
    title: text(50).optional(),
    items: z.array(text(60)).min(2).max(5),
  }),
  quote_card: z.strictObject({
    quote: text(160),
    attribution: text(50),
    source: text(40).optional(),
  }),
  code_block: z
    .strictObject({
      language: text(16),
      code: z
        .string()
        .min(1)
        .max(400)
        .refine((code) => code.trim() !== "", "code cannot be blank")
        .refine((code) => code.split("\n").length <= 12, "at most 12 lines"),
      caption: text(60).optional(),
      highlightLines: z.array(z.int().min(1).max(12)).max(4).default([]),
    })
    .refine((block) => block.highlightLines.every((n) => n <= block.code.split("\n").length), {
      message: "highlightLines must point at lines the code has",
      path: ["highlightLines"],
    }),
  /** A drawn phone or browser frame holding our own text. Never a screenshot of someone's content. */
  device_mockup: z.strictObject({
    device: z.enum(["phone", "browser"]),
    title: text(40).optional(),
    lines: z.array(text(50)).min(1).max(5),
    badge: text(20).optional(),
  }),
  timeline: z.strictObject({
    title: text(50).optional(),
    events: z
      .array(z.strictObject({ when: text(14), what: text(50) }))
      .min(2)
      .max(5),
  }),
  /** A stylised map with one pin. */
  map_callout: z.strictObject({
    region: z.enum(["india", "asia", "europe", "usa", "world"]),
    place: text(28),
    note: text(50).optional(),
  }),
  /** Names the source of a claim on screen. */
  source_card: z.strictObject({
    publisher: text(30),
    headline: text(90),
    date: text(20).optional(),
  }),
  end_card: z.strictObject({
    cta: text(50),
    handle: text(30).optional(),
    nextTease: text(70).optional(),
  }),
} as const satisfies Record<ComponentId, z.ZodType>;

export type ComponentProps = { [K in ComponentId]: z.infer<(typeof COMPONENT_PROPS)[K]> };

/** One line per component for prompts and for the Styles screen. */
export const COMPONENT_NOTES: Record<ComponentId, string> = {
  headline_card: "Opens a story or a section. One strong line.",
  kinetic_captions: "The words themselves, large. For a line with no better visual.",
  lower_third: "Introduces a person or company by name.",
  stat_callout: "One number that matters, with what it measures.",
  bar_chart: "Compares 2 to 6 values. Needs sourced figures.",
  line_chart: "Shows change over time. Needs sourced figures.",
  comparison: "Two options, side by side.",
  bullet_list: "2 to 5 short points that build one at a time.",
  quote_card: "A direct quote with who said it.",
  code_block: "A short code or config snippet.",
  device_mockup: "A product or app moment, drawn as a phone or browser.",
  timeline: "2 to 5 dated events in order.",
  map_callout: "Where something happened.",
  source_card: "Shows where a claim comes from.",
  end_card: "The sign-off and the ask. Always last.",
};

export const SceneTransition = z.enum(["cut", "fade", "slide", "wipe"]);
export type SceneTransition = z.infer<typeof SceneTransition>;

export const Scene = z.object({
  id: z.string().regex(/^S\d+$/, "S1, S2, ..."),
  component: ComponentId,
  /** Checked against the component's own schema in `validateScenePlan`. */
  props: z.record(z.string(), z.unknown()),
  /** The script lines spoken while this scene is on screen. Whole lines, in order. */
  lineIds: z.array(z.string()).min(1),
  /** How this scene arrives. */
  transition: SceneTransition.default("cut"),
});
export type Scene = z.infer<typeof Scene>;

export const ScenePlan = z.object({
  styleSlug: z.string().min(1),
  scenes: z.array(Scene).min(2),
});
export type ScenePlan = z.infer<typeof ScenePlan>;

export interface ScenePlanProblem {
  sceneId?: string;
  problem: string;
}

/** The most scenes in a row that may use the same component before the video looks templated. */
export const MAX_SAME_COMPONENT_RUN = 2;

/**
 * Everything wrong with a scene plan, as sentences the planner can act on.
 * An empty list means the plan can be rendered.
 */
export function validateScenePlan(
  plan: ScenePlan,
  script: Pick<Script, "lines" | "styleSlug">,
  style: { components: readonly ComponentId[] },
): ScenePlanProblem[] {
  const problems: ScenePlanProblem[] = [];
  const allowed = new Set<string>(style.components);
  const ids = new Set<string>();
  const lineText = new Map(script.lines.map((line) => [line.id, line.text]));

  if (plan.styleSlug !== script.styleSlug) {
    problems.push({
      problem: `the plan is for style ${plan.styleSlug} but the script is for ${script.styleSlug}`,
    });
  }

  for (const scene of plan.scenes) {
    if (ids.has(scene.id)) problems.push({ sceneId: scene.id, problem: "duplicate scene id" });
    ids.add(scene.id);

    if (!allowed.has(scene.component)) {
      problems.push({
        sceneId: scene.id,
        problem: `component ${scene.component} is not in this style. Use one of: ${[...allowed].join(", ")}`,
      });
    }
    const parsed = COMPONENT_PROPS[scene.component].safeParse(scene.props);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        problems.push({
          sceneId: scene.id,
          problem: `${scene.component} props, ${where}${issue.message}`,
        });
      }
    } else if (scene.component === "kinetic_captions") {
      const spoken = new Set(scene.lineIds.flatMap((id) => words(lineText.get(id) ?? "")));
      const { highlight } = parsed.data as ComponentProps["kinetic_captions"];
      for (const phrase of highlight) {
        if (!words(phrase).every((word) => spoken.has(word))) {
          problems.push({
            sceneId: scene.id,
            problem: `kinetic_captions highlights "${phrase}", which this scene's lines never say`,
          });
        }
      }
    }
  }

  // Every line is spoken exactly once, in script order, with no gaps.
  const expected = script.lines.map((line) => line.id);
  const covered = plan.scenes.flatMap((scene) => scene.lineIds);
  if (covered.length !== expected.length || covered.some((id, i) => id !== expected[i])) {
    problems.push({
      problem: `scenes must cover every script line once, in order. Expected ${expected.join(", ")}; got ${covered.join(", ")}`,
    });
  }

  let run = 1;
  for (let i = 1; i < plan.scenes.length; i++) {
    run = plan.scenes[i]!.component === plan.scenes[i - 1]!.component ? run + 1 : 1;
    if (run > MAX_SAME_COMPONENT_RUN) {
      problems.push({
        sceneId: plan.scenes[i]!.id,
        problem: `${plan.scenes[i]!.component} is used more than ${MAX_SAME_COMPONENT_RUN} times in a row`,
      });
    }
  }

  const endCards = plan.scenes.filter((scene) => scene.component === "end_card");
  if (allowed.has("end_card")) {
    if (endCards.length !== 1 || plan.scenes.at(-1)?.component !== "end_card") {
      problems.push({ problem: "the plan must finish with exactly one end_card" });
    }
  }
  return problems;
}

/** Guards the registry itself: every component id has props and a note. */
export function componentIds(): readonly ComponentId[] {
  return COMPONENT_IDS;
}
