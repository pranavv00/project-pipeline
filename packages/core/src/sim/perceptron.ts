export interface LabelledPoint {
  x: number;
  y: number;
  label: 0 | 1;
}
/** The line w0*x + w1*y + b = 0 after some number of corrections. */
export interface PerceptronState {
  w: readonly [number, number];
  b: number;
  /** Points on the wrong side of the line, or on it. */
  wrong: number[];
  /** The misread point that caused this correction. Null before the first. */
  point: number | null;
}
export interface PerceptronRun {
  /** states[i] is the perceptron after i corrections. */
  states: PerceptronState[];
  settled: boolean;
}

const target = (p: LabelledPoint) => (p.label ? 1 : -1);

/** Rosenblatt's rule: visit the points in turn and move the line only when it misreads one. */
export function trainPerceptron(
  points: readonly LabelledPoint[],
  rate: number,
  maxUpdates: number,
): PerceptronRun {
  let w: readonly [number, number] = [0, 0];
  let b = 0;
  const misread = (p: LabelledPoint) => target(p) * (w[0] * p.x + w[1] * p.y + b) <= 1e-12;
  const wrong = () => points.flatMap((p, i) => (misread(p) ? [i] : []));
  const states: PerceptronState[] = [{ w, b, wrong: wrong(), point: null }];
  for (let i = 0; states.at(-1)!.wrong.length > 0; i = (i + 1) % points.length) {
    if (states.length > maxUpdates) return { states, settled: false };
    const p = points[i]!;
    if (!misread(p)) continue;
    const step = rate * target(p);
    w = [w[0] + step * p.x, w[1] + step * p.y];
    b += step;
    states.push({ w, b, wrong: wrong(), point: i });
  }
  return { states, settled: true };
}

/**
 * Whether any straight line puts the two classes on opposite sides. Exact: if
 * the hulls are apart, their closest points are two corners, or a corner and an
 * edge, so one of these directions separates them.
 */
export function linearlySeparable(points: readonly LabelledPoint[]): boolean {
  const ones = points.filter((p) => p.label);
  const zeros = points.filter((p) => !p.label);
  if (!ones.length || !zeros.length) return true;
  const apart = (nx: number, ny: number) => {
    const along = (ps: readonly LabelledPoint[]) => ps.map((p) => p.x * nx + p.y * ny);
    const [a, z] = [along(ones), along(zeros)];
    return Math.min(...a) > Math.max(...z) + 1e-9 || Math.min(...z) > Math.max(...a) + 1e-9;
  };
  return points.some((p, i) =>
    points.slice(i + 1).some((q) => {
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      return apart(dx, dy) || apart(-dy, dx);
    }),
  );
}
