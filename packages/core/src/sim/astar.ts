export interface SearchGrid {
  cols: number;
  rows: number;
  /** Cells are numbered row by row from the top left. */
  walls: ReadonlySet<number>;
  start: number;
  goal: number;
}
export interface SearchRun {
  /** Cells in the order the search closed them. */
  closed: number[];
  /** For each cell the search saw: how many cells were closed when it was opened. */
  openedAt: ReadonlyMap<number, number>;
  /** From start to goal, both included. Null when no way through exists. */
  path: number[] | null;
}

/** Read a drawn map: "#" is a wall, "." is open, "S" is the start and "G" the goal. */
export function parseGrid(lines: readonly string[]): SearchGrid {
  const cols = lines[0]?.length ?? 0;
  if (lines.some((l) => l.length !== cols)) throw new Error("Make every map row the same length");
  const cells = [...lines.join("")];
  const bad = cells.find((c) => !"#.SG".includes(c));
  if (bad) throw new Error(`Use only # . S and G in the map, not ${bad}`);
  const only = (mark: string) => {
    if (cells.filter((c) => c === mark).length !== 1) throw new Error(`Mark exactly one ${mark}`);
    return cells.indexOf(mark);
  };
  const walls = new Set(cells.flatMap((c, i) => (c === "#" ? [i] : [])));
  return { cols, rows: lines.length, walls, start: only("S"), goal: only("G") };
}

/** A* over up, down, left and right steps, guided by the city-block distance to the goal. */
export function searchGrid(g: SearchGrid): SearchRun {
  const guess = (c: number) =>
    Math.abs((c % g.cols) - (g.goal % g.cols)) +
    Math.abs(Math.floor(c / g.cols) - Math.floor(g.goal / g.cols));
  const cost = new Map([[g.start, 0]]);
  const from = new Map<number, number>();
  const openedAt = new Map([[g.start, 0]]);
  const open = new Set([g.start]);
  const closed: number[] = [];
  while (open.size) {
    // Least total estimate first; on a tie, the cell nearer the goal.
    const here = [...open].reduce((a, b) => {
      const d = cost.get(b)! + guess(b) - cost.get(a)! - guess(a);
      return d < 0 || (d === 0 && guess(b) < guess(a)) ? b : a;
    });
    open.delete(here);
    closed.push(here);
    if (here === g.goal) {
      const path = [here];
      while (path[0] !== g.start) path.unshift(from.get(path[0]!)!);
      return { closed, openedAt, path };
    }
    const col = here % g.cols;
    const next = [
      col + 1 < g.cols ? here + 1 : -1,
      here + g.cols < g.cols * g.rows ? here + g.cols : -1,
      col > 0 ? here - 1 : -1,
      here - g.cols,
    ];
    for (const cell of next) {
      const through = cost.get(here)! + 1;
      if (cell < 0 || g.walls.has(cell) || through >= (cost.get(cell) ?? Infinity)) continue;
      cost.set(cell, through);
      from.set(cell, here);
      if (!openedAt.has(cell)) openedAt.set(cell, closed.length);
      open.add(cell);
    }
  }
  return { closed, openedAt, path: null };
}
