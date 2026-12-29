import {
  estimateDurationSec,
  onScreenFacts,
  PARTS,
  ScenePlan,
  validateScenePlan,
  type Chapter,
  type ComponentId,
  type Scene,
  type Script,
} from "@studio/core";
import type { Brand } from "@studio/db";
import type { BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import { checkPlan, choices, partCatalog } from "./plan-scenes";
import { describeBrand, roleNotes } from "./shared";
import { z } from "zod";

export interface PlanChapterInput {
  brand: Brand;
  script: Pick<Script, "styleSlug" | "sources">;
  chapter: Chapter;
  /** The lines to draw. The title card's line is already taken out. */
  lines: Script["lines"];
  components: readonly ComponentId[];
  /** Set to replace one scene: the answer is a single scene over these lines. */
  repair?: { scene: Scene; problems: readonly string[] };
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

const TASK = `Your task: draw one chapter of a documentary. Use only the listed parts and their exact props. Cover each whole line once, in order, starting with S1, usually one scene per line.
Draw what the line says, literally. If it says a machine adds, show the machine adding; if it names a person, show their card; if it gives a year, move through time. Reach for plain type only when nothing can be drawn. Use at least three kinds of part in a chapter of more than six scenes, never the same part three times running, and respect each part's limit per chapter. A part needs the seconds its limits give, so join short lines or pick a quicker part.
Where a part lists actions, anchor them to the exact word that triggers them, so the picture moves when the voice says it. A scene longer than 6 seconds needs an anchor or a split.
Write short on-screen copy in the script language. Show only numbers, years and names that the chapter's lines or claims give. Text in quotation marks must be one of the script's own quotes.
Review feedback, when given, lists what was wrong with an earlier version. Fix every problem that touches these lines.`;

/** A plan with one scene is a repair. Whole chapters go through ScenePlan. */
const Repair = z.object({ scenes: z.array(ScenePlan.shape.scenes.element).length(1) });

/** Plan the moving pictures for one chapter, or redraw one scene of it. */
export async function planChapter(runner: AgentRunner, input: PlanChapterInput): Promise<Scene[]> {
  const { brand, script, chapter, lines, repair } = input;
  const components = input.components.filter(
    (id) =>
      !["chapter_title", "end_card"].includes(id) &&
      !PARTS[id].filledByCode &&
      !(repair && id === repair.scene.component) &&
      (PARTS[id].looks?.includes(chapter.look) ?? true),
  );
  // The title card is added by code, so this chapter is checked as one that needs none.
  const scoped = {
    styleSlug: script.styleSlug,
    sources: script.sources,
    lines,
    chapters: [{ ...chapter, kind: "cold_open" as const }],
  };
  const check = ({ scenes }: { scenes: Scene[] }) => {
    const plan = { styleSlug: script.styleSlug, scenes };
    const problems = [
      ...validateScenePlan(plan, scoped, { components }),
      ...onScreenFacts(plan, scoped),
    ];
    if (problems.length) return dataBlock("scene problems", JSON.stringify(problems));
    return checkPlan(plan, { style: { spec: { components } }, script: scoped });
  };
  const notes = components.map((id) => {
    const { actions, maxPerChapter, minMs, maxMs } = PARTS[id];
    const seconds = { min: minMs / 1000, max: maxMs && maxMs / 1000 };
    return [id, { atMostPerChapter: maxPerChapter, seconds, actions }];
  });
  const { output } = await runner.run({
    role: "scene_planner",
    schema: repair
      ? Repair
      : ScenePlan.pick({ scenes: true }).extend({
          scenes: z.array(ScenePlan.shape.scenes.element).min(1),
        }),
    // The catalog comes first and never changes within a film, so later chapters read it from cache.
    system: systemPrompt(
      TASK,
      `Parts: ${partCatalog(components)}`,
      `Limits and actions: ${JSON.stringify(notes)}`,
      describeBrand(brand),
      roleNotes(input.notes ?? []),
    ),
    prompt: [
      dataBlock("chapter", JSON.stringify(chapter)),
      dataBlock(
        "lines",
        JSON.stringify(
          lines.map((line) => ({
            id: line.id,
            text: line.text,
            seconds: Number(
              estimateDurationSec({ language: brand.language, lines: [line] }).toFixed(1),
            ),
            claims: line.claims,
          })),
        ),
      ),
      ...(repair
        ? [
            `Replace this one scene. Return exactly one scene covering ${repair.scene.lineIds.join(", ")} with a different part.`,
            dataBlock("scene", JSON.stringify(repair)),
          ]
        : []),
    ].join("\n\n"),
    tools: "none",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: fixtureKeyFor(JSON.stringify([brand.slug, chapter, lines, repair ?? null])),
    offline: () => ({ scenes: offlineChapter(input, components) }),
    check,
  });
  return output.scenes;
}

/** Offline, prefer drawn evidence and keep to every part's limit per chapter. */
function offlineChapter(
  { lines, script, repair }: PlanChapterInput,
  components: readonly ComponentId[],
): Scene[] {
  const used = new Map<ComponentId, number>();
  const kinds = new Set<string>();
  const scenes: Scene[] = [];
  const shown = (scene: Scene) => onScreenFacts({ scenes: [scene] }, { lines }).length === 0;
  for (const [i, line] of (repair ? lines.slice(0, 1) : lines).entries()) {
    const options = choices(line, script)
      .filter((v) => components.includes(v.component))
      .map((v): Scene => ({
        ...v,
        id: `S${i + 1}`,
        lineIds: repair ? repair.scene.lineIds : [line.id],
        transition: i ? "slide" : "cut",
      }))
      .filter((s) => shown(s) && (used.get(s.component) ?? 0) < PARTS[s.component].maxPerChapter);
    const fresh = options.filter((s) => s.component !== scenes.at(-1)?.component);
    const pick = fresh.find((s) => !kinds.has(PARTS[s.component].kind)) ?? fresh[0] ?? options[0];
    // Leave the line undrawn: the plan check then names it.
    if (!pick) break;
    used.set(pick.component, (used.get(pick.component) ?? 0) + 1);
    kinds.add(PARTS[pick.component].kind);
    scenes.push(pick);
  }
  return scenes;
}
