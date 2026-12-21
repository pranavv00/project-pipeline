import { z } from "zod";
import { COMPONENT_IDS, ComponentId, SceneTransition } from "./components";
import type { Script } from "./script";
import type { TimedScene } from "./media";
import { words } from "./text";

import type { TimedAction } from "./cues";
import { COMPONENT_PROPS, PARTS, type ComponentProps, type PartManifest } from "./parts";
export { SceneTransition } from "./components";
export * from "./parts";
export const Anchor = z.strictObject({
  lineId: z.string(),
  word: z.string().trim().min(1).max(32),
  occurrence: z.int().min(1).default(1),
  action: z.string().min(1).max(24),
});
export type Anchor = z.infer<typeof Anchor>;
/** Ignore surrounding punctuation, preserving case and punctuation inside a word. */
export function anchorMatches(token: string, word: string) {
  return (
    token === word || token.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "") === word
  );
}
export const Scene = z.object({
  id: z.string().regex(/^S\d+$/, "S1, S2, ..."),
  component: ComponentId,
  /** The timing pass treats omitted anchors as an empty list and preserves legacy plan JSON. */
  anchors: z.array(Anchor).max(8).optional(),
  seed: z.int().nonnegative().optional(),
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
  script: Pick<Script, "lines" | "styleSlug" | "chapters">,
  style: { components: readonly ComponentId[] },
  timed: readonly TimedScene[] = [],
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
    const part = PARTS[scene.component];
    for (const a of scene.anchors ?? []) {
      if (!part.actions.includes(a.action))
        problems.push({
          sceneId: scene.id,
          problem: scene.component + " does not support action " + a.action,
        });
      if (
        !scene.lineIds.includes(a.lineId) ||
        (lineText.get(a.lineId) ?? "").split(/\s+/).filter((t) => anchorMatches(t, a.word)).length <
          a.occurrence
      )
        problems.push({
          sceneId: scene.id,
          problem: "Copy anchor " + a.word + " from a line spoken in this scene",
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

  const chapterOf = new Map(script.lines.map((l) => [l.id, l.chapterId]));
  const chapterId = (scene: Scene) => chapterOf.get(scene.lineIds[0]!);
  if (script.chapters) {
    for (const scene of plan.scenes)
      if (scene.lineIds.some((id) => chapterOf.get(id) !== chapterId(scene)))
        problems.push({ sceneId: scene.id, problem: "Split this scene at the chapter boundary" });
    for (const chapter of script.chapters) {
      const scenes = plan.scenes.filter((s) => chapterId(s) === chapter.id);
      if (chapter.kind === "chapter" && scenes[0]?.component !== "chapter_title")
        problems.push({ problem: chapter.id + " must open with its generated chapter_title" });
      if (scenes.length > 6 && new Set(scenes.map((s) => PARTS[s.component].kind)).size < 3)
        problems.push({ problem: chapter.id + " needs at least three kinds of parts" });
      const counts = new Map<ComponentId, number>();
      for (const scene of scenes) {
        const part = PARTS[scene.component];
        const count = (counts.get(scene.component) ?? 0) + 1;
        counts.set(scene.component, count);
        if (count > part.maxPerChapter)
          problems.push({
            sceneId: scene.id,
            problem:
              "Use " +
              scene.component +
              " at most " +
              part.maxPerChapter +
              " times in " +
              chapter.id,
          });
        if (part.looks && !part.looks.includes(chapter.look))
          problems.push({ sceneId: scene.id, problem: "Choose a part drawn for " + chapter.look });
        const clock = timed.find((t) => t.id === scene.id);
        if (clock) {
          const duration = clock.endMs - clock.startMs;
          const actions = clock.actions ?? [];
          const work = parsedWork(scene, actions);
          if (duration < work.needsMs)
            problems.push({
              sceneId: scene.id,
              problem: `${scene.component} needs ${Math.ceil(work.needsMs)} ms to finish and the scene lasts ${Math.round(duration)} ms. Give it less to do, or more lines`,
            });
          if (duration < part.minMs || duration > (part.maxMs ?? Infinity))
            problems.push({
              sceneId: scene.id,
              problem:
                "Adjust duration to the reading time of " +
                scene.component +
                " (minimum " +
                part.minMs +
                " ms)",
            });
          const changes = [0, ...actions.map((a) => a.atMs), ...work.cuesMs, duration].sort(
            (a, b) => a - b,
          );
          // Parts filled by code scroll or roll from end to end, so their picture never holds still.
          if (!part.filledByCode && changes.some((v, i) => i > 0 && v - changes[i - 1]! > 6000))
            problems.push({
              sceneId: scene.id,
              problem: "Change the picture at least every 6 seconds",
            });
        }
      }
    }
  }
  let run = 1;
  for (let i = 1; i < plan.scenes.length; i++) {
    run =
      chapterId(plan.scenes[i]!) === chapterId(plan.scenes[i - 1]!) &&
      plan.scenes[i]!.component === plan.scenes[i - 1]!.component
        ? run + 1
        : 1;
    if (run > MAX_SAME_COMPONENT_RUN) {
      problems.push({
        sceneId: plan.scenes[i]!.id,
        problem: `${plan.scenes[i]!.component} is used more than ${MAX_SAME_COMPONENT_RUN} times in a row`,
      });
    }
  }

  const endCards = plan.scenes.filter((scene) => scene.component === "end_card");
  if (!script.chapters && allowed.has("end_card")) {
    if (endCards.length !== 1 || plan.scenes.at(-1)?.component !== "end_card") {
      problems.push({ problem: "the plan must finish with exactly one end_card" });
    }
  }
  return problems;
}

/** What a part's own work asks of its scene: the time to finish, and when it changes the picture. */
function parsedWork(scene: Scene, actions: readonly TimedAction[]) {
  const parsed = COMPONENT_PROPS[scene.component].safeParse(scene.props);
  if (!parsed.success) return { needsMs: 0, cuesMs: [] };
  // The registry is keyed by id, so the props parsed for this id are the ones its manifest takes.
  const part = PARTS[scene.component] as unknown as PartManifest<ComponentId>;
  const props = parsed.data as ComponentProps[ComponentId];
  return {
    needsMs: part.needsMs?.(props, actions) ?? 0,
    cuesMs: part.cues(props, actions).map((cue) => cue.atMs),
  };
}

/** Guards the registry itself: every component id has props and a note. */
export function componentIds(): readonly ComponentId[] {
  return COMPONENT_IDS;
}
