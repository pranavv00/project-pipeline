import { z } from "zod";
import { LookPackId, type LookPack } from "./look-pack";
import { YearRange, PARTS, COMPONENT_PROPS, type ComponentProps, type PartManifest } from "./parts";
import type { ComponentId } from "./components";
import type { Script } from "./script";
import type { ScenePlan, ScenePlanProblem } from "./scene";
import { timeScenes, type VoiceTrack, type TimedScene } from "./media";
import type { Cue } from "./cues";

export const ChapterKind = z.enum(["hook", "cold_open", "chapter", "epilogue", "credits"]);
export type ChapterKind = z.infer<typeof ChapterKind>;
export const Mood = z.enum(["tense", "wonder", "sombre", "hopeful", "neutral", "triumphant"]);
export type Mood = z.infer<typeof Mood>;
export const Chapter = z.strictObject({
  id: z.string().regex(/^C\d+$/),
  kind: ChapterKind,
  number: z.int().positive().optional(),
  title: z.string().trim().min(1).max(48),
  years: YearRange.optional(),
  look: LookPackId,
  mood: Mood,
});
export type Chapter = z.infer<typeof Chapter>;
type Ruler = z.infer<typeof YearRange>;

/** Generate the opening scene's data from the chapter, never from planner copy. */
export function chapterTitle(chapter: Chapter, ruler: Ruler) {
  return COMPONENT_PROPS.chapter_title.parse({
    number: chapter.number,
    title: chapter.title,
    years: chapter.years,
    ruler,
  });
}

/** Check an outline or a completed film. A single numbered chapter can be rendered as an excerpt. */
export function validateFilm(
  script: Pick<Script, "chapters" | "lines">,
  ruler: Ruler,
  plan?: ScenePlan,
  options: { excerpt?: boolean; lookPacks?: readonly LookPackId[] } = {},
): ScenePlanProblem[] {
  const issues: ScenePlanProblem[] = [];
  const report = (problem: string) => issues.push({ problem });
  const chapters = script.chapters;
  if (!chapters) {
    if (script.lines.some((l) => l.chapterId))
      report("Remove chapter ids or supply a chapter outline");
    if (plan?.scenes.some((s) => s.component === "chapter_title"))
      report("Remove the title card from a short video");
    return issues;
  }
  if (ruler.from >= ruler.to) report("Set an increasing film ruler");
  const order = chapters.map((c) => c.kind).join(" ");
  if (
    !(options.excerpt && order === "chapter") &&
    !/^(hook )?(cold_open )?(chapter )+(epilogue )?credits$/.test(order)
  )
    report(
      "Order the film as optional hook and cold open, chapters, optional epilogue, then credits",
    );
  const ids = chapters.map((c) => c.id);
  if (new Set(ids).size !== ids.length) report("Give every chapter a unique id");
  let last = -1;
  for (const l of script.lines) {
    const i = ids.indexOf(l.chapterId ?? "");
    if (i < 0) report(l.id + " must name one chapter in the outline");
    else if (i < last) report(l.id + " is out of chapter order");
    else last = i;
  }
  let n = 0;
  for (const c of chapters) {
    if (
      !LookPackId.safeParse(c.look).success ||
      (options.lookPacks && !options.lookPacks.includes(c.look))
    )
      report(c.id + " uses an unknown or disallowed look pack " + c.look);
    if (c.kind === "chapter" ? c.number !== ++n : c.number !== undefined)
      report(c.id + " must follow chapter numbering from 1, with numbers only on chapters");
    const lines = script.lines.filter((l) => l.chapterId === c.id);
    if (!lines.length && c.kind !== "credits" && c.kind !== "hook")
      report("Write narration for " + c.id);
    if (c.years) {
      if (c.years.from > c.years.to || c.years.from < ruler.from || c.years.to > ruler.to)
        report(c.id + " years must lie within the film ruler");
      for (const year of new Set([c.years.from, c.years.to]))
        if (
          !lines.some((l) =>
            l.claims.some(
              (cl) => cl.figure?.value === year || cl.text.match(/-?\d+/g)?.includes(String(year)),
            ),
          )
        )
          report(c.id + " needs a claim for " + year);
    }
    if (plan) {
      const scenes = plan.scenes.filter((s) => lines.some((l) => s.lineIds.includes(l.id)));
      const titles = scenes.filter((s) => s.component === "chapter_title");
      if (c.kind === "chapter") {
        const title = titles[0];
        const expected = COMPONENT_PROPS.chapter_title.safeParse({
          number: c.number,
          title: c.title,
          years: c.years,
          ruler,
        });
        const actual = COMPONENT_PROPS.chapter_title.safeParse(title?.props);
        if (
          titles.length !== 1 ||
          scenes[0] !== title ||
          !actual.success ||
          !expected.success ||
          JSON.stringify(actual.data) !== JSON.stringify(expected.data)
        )
          report(c.id + " must open with its generated chapter_title and ruler");
      } else if (titles.length) report("Remove chapter_title from " + c.id);
    }
  }
  return issues;
}

export interface FilmChapter {
  chapter: Chapter;
  look: LookPack;
  scenes: TimedScene[];
  cues: Cue[];
}
export interface FilmPlan {
  chapters: FilmChapter[];
}

function cuesFor<K extends ComponentId>(id: K, scene: TimedScene) {
  const part: PartManifest<K> = PARTS[id];
  const props = COMPONENT_PROPS[id].parse(scene.props) as ComponentProps[K];
  return part.cues(props, scene.actions ?? []);
}

/** Derive scenes and cues on the voice clock. Shorts use the caller's default look. */
export function filmPlan(
  script: Script,
  plan: ScenePlan,
  voice: VoiceTrack,
  looks: Partial<Record<LookPackId, LookPack>>,
  defaultLook: LookPackId = "studio_clean",
): FilmPlan {
  const timed = timeScenes(plan, voice);
  const chapters: Chapter[] = script.chapters ?? [
    {
      id: "C1",
      kind: "chapter",
      title: script.workingTitle.slice(0, 48),
      look: defaultLook,
      mood: "neutral",
    },
  ];
  const owners = new Map(
    script.lines.map((l) => [l.id, l.chapterId ?? (!script.chapters ? "C1" : undefined)]),
  );
  for (const scene of timed) {
    const owner = owners.get(scene.lineIds[0]!);
    if (
      !chapters.some((c) => c.id === owner) ||
      scene.lineIds.some((id) => owners.get(id) !== owner)
    )
      throw new Error(scene.id + " must belong to one chapter");
  }
  return {
    chapters: chapters.map((chapter) => {
      const look = looks[chapter.look];
      if (!look) throw new Error("Missing look pack " + chapter.look);
      const allowed = new Set<string>(["cut", ...look.transitions]);
      const scenes = timed
        .filter((s) => owners.get(s.lineIds[0]!) === chapter.id)
        .map((s) => (allowed.has(s.transition) ? s : { ...s, transition: look.transitions[0]! }));
      const cues = scenes
        .flatMap((s) =>
          cuesFor(s.component, s)
            .filter((c) => c.atMs < s.endMs - s.startMs)
            .map((c) => ({ ...c, atMs: s.startMs + c.atMs, sceneId: s.id, chapterId: chapter.id })),
        )
        .sort((a, b) => a.atMs - b.atMs);
      return { chapter, look, scenes, cues };
    }),
  };
}
