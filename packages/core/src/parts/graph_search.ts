import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { parseGrid, searchGrid } from "../sim/astar";
import type { CueAt, TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    /** One string a row: # wall, . open, S start, G goal. */
    map: z
      .array(z.string().regex(/^[#.SG]{4,24}$/, "4 to 24 of # . S G"))
      .min(4)
      .max(14),
    msPerCell: z.int().min(33).max(400).default(60),
  })
  .superRefine((p, ctx) => {
    try {
      if (!searchGrid(parseGrid(p.map)).path) refuse(ctx, "No way leads from S to G", ["map"]);
    } catch (error) {
      refuse(ctx, (error as Error).message, ["map"]);
    }
  });
type Props = z.infer<typeof schema>;
export function gridSearch(p: Props) {
  const grid = parseGrid(p.map);
  return { grid, run: searchGrid(grid) };
}
/** When each cell closes, then when the way back is drawn. */
export function searchTimes(p: Props, actions: readonly TimedAction[]) {
  const { run } = gridSearch(p);
  const cells = stepTimes(run.closed.length, p.msPerCell, actions, "search");
  return { cells, pathMs: cells.at(-1)! + 260 };
}
export const PATH_DRAWS_MS = 700;
export const manifest: Manifest<"graph_search", Props> = {
  id: "graph_search",
  kind: "network",
  note: "A* searching a map cell by cell until it finds the shortest way.",
  actions: ["search"],
  cues: (p, a): CueAt[] => {
    const { cells, pathMs } = searchTimes(p, a);
    return [
      ...cells.map((atMs) => ({ name: "tick" as const, atMs })),
      { name: "whoosh", atMs: pathMs },
      { name: "ping", atMs: pathMs + PATH_DRAWS_MS },
    ];
  },
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, searchTimes(p, a).pathMs + PATH_DRAWS_MS),
  needsMs: (p, a) => searchTimes(p, a).pathMs + PATH_DRAWS_MS + 700,
  minMs: 3000,
  maxPerChapter: 2,
};
