import { createHash } from "node:crypto";
import {
  PARTS,
  COMPONENT_PROPS,
  numbersIn,
  ScenePlan,
  validateScenePlan,
  words,
  type ComponentId,
  type FrameCheck,
  type Scene,
  type ScenePlanProblem,
  type Script,
  type ScriptLine,
} from "@studio/core";
import type { Brand, Style } from "@studio/db";
import { z } from "zod";
import type { BrainNote } from "../brain/brain";
import { dataBlock, operatorNote, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { describeBrand, roleNotes } from "./shared";

/** What planning needs of a script: a film plans one chapter of it at a time. */
export type PlanScript = Pick<Script, "lines" | "sources" | "styleSlug" | "chapters">;

export interface PlanScenesInput {
  brand: Brand;
  style: Style;
  script: Script;
  problems?: readonly (ScenePlanProblem | FrameCheck["scenes"][number] | string)[];
  /** What the operator asked to change. */
  operatorNote?: string;
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

const TASK = `Your task: plan the visuals from the narration. Use only the listed components and their exact props. Write short on-screen copy in the script language. Cover each whole line once, in order, starting with S1. Vary components with the content, never the same component three times running. Finish with exactly one end_card.
Only show chart values and stats from claim figures, in their original units. Credit chart sources. Previous problems, when given, are what a review or the frame check found in an earlier version. Fix every one.`;

/** Chart values and stats must be claim figures in their own units. */
export function checkPlan(
  plan: ScenePlan,
  { style, script }: { style: { spec: Pick<Style["spec"], "components"> }; script: PlanScript },
): string | undefined {
  const errors = validateScenePlan(plan, script, style.spec);
  if (errors.length) return dataBlock("scene validation errors", JSON.stringify(errors));
  const claims = script.lines.flatMap((l) => l.claims);
  const figures = claims.flatMap((c) => c.figure ?? []);
  // A label can carry a year or version from the claim text, or another sourced value.
  const mentioned = new Set([
    ...claims.flatMap((c) => numbersIn(c.text)),
    ...figures.flatMap((f) => [f.value, ...numbersIn(f.label)]),
  ]);
  const supportedLabels = (...labels: string[]) =>
    labels.flatMap(numbersIn).every((n) => mentioned.has(n));
  const backed = (value: number, unit = "") =>
    figures.some(
      (f) =>
        f.value === value &&
        (f.unit ?? "").replace(/\s/g, "").toLowerCase() === unit.replace(/\s/g, "").toLowerCase(),
    );
  for (const scene of plan.scenes) {
    const problem = `${scene.id} must use only sourced claim figures and their units.`;
    if (scene.component === "stat_callout") {
      const stat = COMPONENT_PROPS.stat_callout.parse(scene.props);
      if (!supportedLabels(stat.label)) return problem;
      for (const text of [stat.value, stat.delta]) {
        if (!text) continue;
        const values = numbersIn(text);
        const unit = text.replace(/[+−\-\d०-९,.\s]/gu, "");
        if (values.length !== 1 || !backed(values[0]!, unit)) return problem;
      }
    } else if (scene.component === "bar_chart") {
      const chart = COMPONENT_PROPS.bar_chart.parse(scene.props);
      if (!supportedLabels(chart.title, ...chart.bars.map((b) => b.label))) return problem;
      if (chart.bars.some((b) => !backed(b.value, chart.unit))) return problem;
    } else if (scene.component === "line_chart") {
      const chart = COMPONENT_PROPS.line_chart.parse(scene.props);
      if (!supportedLabels(chart.title, ...chart.xLabels, ...chart.series.map((s) => s.name)))
        return problem;
      if (chart.series.some((s) => s.values.some((v) => !backed(v, chart.unit)))) return problem;
    }
  }
  return undefined;
}

/** The parts a planner may use, with their exact props. Code alone fills the rest. */
export function partCatalog(components: readonly ComponentId[]): string {
  return JSON.stringify(
    components
      .filter((id) => !PARTS[id].filledByCode)
      .map((id) => [id, PARTS[id].note, z.toJSONSchema(COMPONENT_PROPS[id])]),
  );
}

/** Choose and validate renderable scenes, including any requested repairs. */
export async function planScenes(runner: AgentRunner, input: PlanScenesInput): Promise<ScenePlan> {
  const { brand, style, script, problems } = input;
  const prompt = [
    `Style ${style.slug}. ${style.spec.pacing} ${style.spec.notes}`,
    partCatalog(style.spec.components),
    dataBlock("script", JSON.stringify(script)),
    dataBlock("previous problems", JSON.stringify(problems ?? [])),
    ...operatorNote(input.operatorNote),
  ].join("\n\n");
  const { output } = await runner.run({
    role: "scene_planner",
    schema: ScenePlan,
    system: systemPrompt(describeBrand(brand), roleNotes(input.notes ?? []), TASK),
    prompt,
    tools: "none",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: createHash("sha256")
      .update(
        JSON.stringify([brand.slug, script, problems ?? [], ...operatorNote(input.operatorNote)]),
      )
      .digest("hex")
      .slice(0, 20),
    offline: () => offlinePlan(input),
    check: (plan) => checkPlan(plan, input),
  });
  return output;
}

// Words a shortened phrase must not end on, or it reads as cut off.
const TRAILING =
  /(?:\s+(?:a|an|the|of|in|on|to|for|with|and|or|by|at|from|into|about|your|its|our|their|this|that))+$/iu;

/**
 * Fit text in `max` characters as a whole phrase: its first clause if that
 * fits, else whole words with no dangling article or preposition. Never an
 * ellipsis, which the frame check fails as cut-off text.
 */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const clause = text.split(/(?<=[.?!;:,])\s+|\s+[—–-]\s+/u)[0]!.replace(/[.,;:]+$/u, "");
  if (clause.length <= max && words(clause).length >= 2) return clause;
  const prefix = text.slice(0, max + 1);
  const cut = (prefix.replace(/\s+\S*$/u, "") || text.slice(0, max)).replace(/[\s,;:—–-]+$/u, "");
  return cut.replace(TRAILING, "") || cut;
}

export type Visual = Pick<Scene, "component" | "props">;

export function choices(line: ScriptLine, script: Pick<Script, "sources">): Visual[] {
  const { text, claims } = line;
  const visuals: Visual[] = [];
  const add = (component: ComponentId, props: Scene["props"]) => {
    if (COMPONENT_PROPS[component].safeParse(props).success) visuals.push({ component, props });
  };
  const publisher = script.sources.find((s) => s.url === claims[0]?.sourceUrl)?.publisher;
  const figures = claims.flatMap((c) => c.figure ?? []);
  const first = figures[0];
  if (first) {
    const { unit, value, label } = first;
    const bars = figures
      .filter((f) => f.unit === unit)
      .slice(0, 6)
      .map((f) => ({ label: shorten(f.label, 18), value: f.value }));
    if (bars.length >= 2 && publisher)
      add("bar_chart", {
        title: shorten(claims.find((c) => c.figure)?.text ?? text, 60),
        unit,
        bars,
        source: shorten(publisher, 40),
      });
    // Avoid truncating or rounding figures that do not fit the stat layout.
    const amount = value.toLocaleString("en-US", {
      useGrouping: false,
      maximumSignificantDigits: 17,
    });
    if (Number(amount) === value && !/[0-9०-९.,+-]/.test(unit ?? "")) {
      const display = unit === "₹" || unit === "$" ? unit + amount : amount + (unit ?? "");
      add("stat_callout", { value: display, label });
    }
  }
  const quote = /[“"]([^”"]+)[”"]/.exec(text)?.[1];
  if (quote && publisher) add("quote_card", { quote, attribution: shorten(publisher, 50) });
  const comparison = text.split(/\s+(?:vs\.?|versus|instead of|बनाम|की जगह)\s+/i);
  if (comparison.length === 2) {
    const side = (phrase: string) => {
      const [heading, ...rest] = phrase.split(/\s+/);
      return { heading, points: [shorten(rest.join(" ") || phrase, 40)] };
    };
    add("comparison", { left: side(comparison[0]!), right: side(comparison[1]!) });
  }
  const items = text.split(/[,;]\s+|\s+और\s+/).map((t) => shorten(t, 60));
  if (items.length >= 3) add("bullet_list", { items: items.slice(0, 5) });
  const place =
    /\b(India|Delhi|Mumbai|Bengaluru|Chennai|Hyderabad|Pune|Kolkata|Jaipur)\b|भारत|दिल्ली|मुंबई|बेंगलुरु/i.exec(
      text,
    )?.[0];
  if (place) add("map_callout", { place, region: "india", note: shorten(text, 50) });
  if (/\b(phone|app|screen|device)\b|फ़ोन|ऐप/i.test(text))
    add("device_mockup", { device: "phone", lines: [shorten(text, 50)] });
  if (publisher)
    add("source_card", { publisher: shorten(publisher, 30), headline: shorten(text, 90) });
  add("headline_card", { headline: shorten(text, 70) });
  add("kinetic_captions", {
    highlight: words(text)
      .filter((w) => w.length >= 5 && w.length <= 24)
      .slice(0, 2),
  });
  return visuals;
}

/** Prefer visual evidence and rotate general-purpose layouts for plain narration. */
export function offlinePlan({ script, style, problems, operatorNote }: PlanScenesInput): ScenePlan {
  const scenes: Scene[] = [];
  for (const [index, line] of script.lines.entries()) {
    const id = `S${index + 1}`;
    const options = choices(line, script).filter((v) =>
      style.spec.components.includes(v.component),
    );
    const previous = scenes.at(-1)?.component;
    const repair =
      !!operatorNote ||
      problems?.some(
        (p) => typeof p === "string" || (!("ok" in p && p.ok) && (!p.sceneId || p.sceneId === id)),
      );
    if (repair && options.length > 1) {
      // Large kinetic type is what breaks long words, so a repaired scene leaves it.
      const calmer = options.filter((v) => v.component !== "kinetic_captions");
      if (calmer.length) options.splice(0, options.length, ...calmer);
      if (options.length > 1) options.push(options.shift()!);
    }
    const visual =
      index === script.lines.length - 1
        ? { component: "end_card" as const, props: { cta: shorten(line.text, 50) } }
        : (options.find((v) => v.component !== previous) ?? options[0]);
    if (!visual || (visual.component === previous && scenes.at(-2)?.component === previous)) {
      // A restricted style can hold the same layout across adjacent lines.
      if (!scenes.length) throw new Error(`No suitable opening component for ${style.slug}`);
      scenes.at(-1)!.lineIds.push(line.id);
      continue;
    }
    scenes.push({
      ...visual,
      id,
      lineIds: [line.id],
      transition: visual.component === "end_card" ? "fade" : "cut",
    });
  }
  return { styleSlug: style.slug, scenes };
}
