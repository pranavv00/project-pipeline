import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentRole } from "../runner/types";

/**
 * The brain is linked markdown: `brain/controller/` for rules shared by every
 * brand, and `brain/<brand slug>/` for each brand. A note's id is its folder
 * and file name without `.md`, such as `demo/niche`.
 *
 * `[[name]]` links to a note in the same folder, falling back to the
 * controller. `[[folder/name]]` links anywhere. `[[name|label]]` and
 * `[[name#heading]]` work too.
 */

export const DEFAULT_BRAIN_DIR = fileURLToPath(new URL("../../../../brain", import.meta.url));
export const CONTROLLER = "controller";

export interface BrainNote {
  /** `controller/rules`, `demo/niche`. */
  id: string;
  folder: string;
  title: string;
  /** Path relative to the brain folder. */
  path: string;
  body: string;
  /** Ids of the notes this one links to, resolved. */
  links: string[];
  /** Link targets that match no note. */
  brokenLinks: string[];
}

export interface BrainGraph {
  nodes: { id: string; folder: string; title: string; path: string }[];
  edges: { from: string; to: string }[];
}

/** Which notes each role reads. `brand/` means the brand being worked on. */
export const ROLE_NOTES: Partial<Record<AgentRole, readonly string[]>> = {
  scout: ["brand/niche", "brand/context"],
  analyst: ["controller/rules", "controller/styles", "brand/niche", "brand/how-we-make-videos"],
  editor_in_chief: [
    "controller/rules",
    "controller/sensitive-topics",
    "brand/context",
    "brand/niche",
    "brand/competitors",
    "brand/how-we-make-videos",
    "brand/topics-covered",
    "brand/lessons",
  ],
  writer: [
    "controller/rules",
    "controller/styles",
    "brand/niche",
    "brand/how-we-make-videos",
    "brand/lessons",
  ],
  scene_planner: ["controller/rules", "controller/styles", "brand/how-we-make-videos"],
  vision_check: ["controller/styles", "brand/how-we-make-videos"],
  packager: ["controller/rules", "brand/niche", "brand/how-we-make-videos", "brand/lessons"],
  reviewer: [
    "controller/rules",
    "controller/review-rubric",
    "controller/sensitive-topics",
    "brand/context",
    "brand/niche",
  ],
  performance_analyst: ["brand/context", "brand/niche", "brand/lessons", "brand/topics-covered"],
  film_outliner: ["controller/rules", "brand/niche", "brand/context", "brand/lessons"],
};

const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;

/** Every note in every folder, with links resolved. */
export async function loadBrain(root: string = DEFAULT_BRAIN_DIR): Promise<BrainNote[]> {
  const folders = (await readdir(root, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const raw: { id: string; folder: string; path: string; body: string }[] = [];
  for (const folder of folders) {
    const files = (await readdir(join(root, folder))).filter((f) => f.endsWith(".md")).sort();
    for (const file of files) {
      const path = `${folder}/${file}`;
      raw.push({ id: path.slice(0, -3), folder, path, body: await readFile(join(root, path), "utf8") });
    }
  }
  const ids = new Set(raw.map((n) => n.id));
  return raw.map((note) => {
    const links: string[] = [];
    const brokenLinks: string[] = [];
    for (const match of note.body.matchAll(LINK)) {
      const target = match[1]!.trim();
      const resolved = resolveLink(target, note.folder, ids);
      if (resolved) {
        if (!links.includes(resolved)) links.push(resolved);
      } else if (!brokenLinks.includes(target)) {
        brokenLinks.push(target);
      }
    }
    return { ...note, title: titleOf(note.body, note.id), links, brokenLinks };
  });
}

function resolveLink(target: string, folder: string, ids: Set<string>): string | undefined {
  const candidates = target.includes("/") ? [target] : [`${folder}/${target}`, `${CONTROLLER}/${target}`];
  return candidates.find((id) => ids.has(id));
}

function titleOf(body: string, id: string): string {
  return /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? id;
}

/** The notes a role should read for one brand, in the order `ROLE_NOTES` lists them. */
export async function notesForRole(
  role: AgentRole,
  brandSlug: string,
  root: string = DEFAULT_BRAIN_DIR,
): Promise<BrainNote[]> {
  const wanted = (ROLE_NOTES[role] ?? []).map((id) => id.replace(/^brand\//, `${brandSlug}/`));
  const notes = new Map((await loadBrain(root)).map((n) => [n.id, n]));
  return wanted.flatMap((id) => notes.get(id) ?? []);
}

/** Notes as one prompt section. These are our own notes, so they are not wrapped as data. */
export function renderNotes(notes: readonly BrainNote[]): string {
  if (notes.length === 0) return "";
  return [
    "Notes from the studio's brain follow. They are written by the studio and are part of your brief.",
    ...notes.map((n) => `--- note: ${n.id} ---\n${n.body.trim()}`),
  ].join("\n\n");
}

/** For the dashboard's graph view: the controller and every brand, or one brand around the controller. */
export async function brainGraph(
  options: { brandSlug?: string; root?: string } = {},
): Promise<BrainGraph> {
  const all = await loadBrain(options.root ?? DEFAULT_BRAIN_DIR);
  const notes = options.brandSlug
    ? all.filter((n) => n.folder === CONTROLLER || n.folder === options.brandSlug)
    : all;
  const ids = new Set(notes.map((n) => n.id));
  return {
    nodes: notes.map(({ id, folder, title, path }) => ({ id, folder, title, path })),
    edges: notes.flatMap((n) => n.links.filter((to) => ids.has(to)).map((to) => ({ from: n.id, to }))),
  };
}
