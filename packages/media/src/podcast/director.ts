/** One stretch of speech by one voice. */
export interface Turn {
  speaker: number;
  startMs: number;
  endMs: number;
}
/** What the viewer sees: everyone, or one seat, numbered from the left. */
export type View = "wide" | number;
export interface Shot {
  startMs: number;
  endMs: number;
  view: View;
}
export interface DirectorSettings {
  /** No shot is shorter than this, so a "yeah" never flips the picture. */
  minShotMs: number;
  /** A change shows the next speaker this long before their first word. */
  leadMs: number;
  /** The film opens on everyone for this long. */
  openingMs: number;
  /** A longer shot gets a look at someone else, for `reliefMs`. */
  maxShotMs: number;
  reliefMs: number;
}
export const DIRECTOR: DirectorSettings = {
  minShotMs: 2000,
  leadMs: 200,
  openingMs: 3000,
  maxShotMs: 28_000,
  reliefMs: 2600,
};

const STEP = 100;
/** What a change of shot costs, in steps of showing the wrong picture. */
const CUT_COST = 8;

/** How well a view fits the people talking at one moment. */
function fit(view: View, talking: readonly number[]) {
  if (!talking.length) return 0.5;
  if (view === "wide") return talking.length > 1 ? 1 : 0.55;
  if (!talking.includes(view)) return 0;
  return talking.length > 1 ? 0.6 : 1;
}

/**
 * Choose the shots: the best path through the views over the whole recording, not a reaction
 * to each turn. Viterbi, with a shot's age in the state so that the shortest shot holds.
 * `seatOf` says where each voice sits.
 */
export function direct(
  turns: readonly Turn[],
  seatOf: readonly number[],
  durationMs: number,
  settings: DirectorSettings = DIRECTOR,
): Shot[] {
  const views: View[] = ["wide", ...[...seatOf].sort((a, b) => a - b)];
  const steps = Math.max(1, Math.ceil(durationMs / STEP));
  const ages = Math.max(1, Math.round(settings.minShotMs / STEP));
  const talking: number[][] = Array.from({ length: steps }, () => []);
  for (const { speaker, startMs, endMs } of turns) {
    const seat = seatOf[speaker]!;
    const last = Math.min(steps, Math.ceil(endMs / STEP));
    for (let t = Math.max(0, Math.floor((startMs - settings.leadMs) / STEP)); t < last; t++)
      if (!talking[t]!.includes(seat)) talking[t]!.push(seat);
  }
  const states = views.length * ages;
  // Age counts up to the shortest shot, then stays: only a full-grown shot may be left.
  let score = new Float64Array(states).fill(-Infinity);
  views.forEach((_, v) => (score[v * ages] = 0));
  const from = Array.from({ length: steps }, () => new Int32Array(states));
  for (let t = 0; t < steps; t++) {
    const next = new Float64Array(states).fill(-Infinity);
    const grown = views.map((_, v) => v * ages + ages - 1);
    const opening = t * STEP < settings.openingMs;
    views.forEach((view, v) => {
      const gain = opening ? (view === "wide" ? 1 : 0) : fit(view, talking[t]!);
      const take = (state: number, before: number, value: number) => {
        if (value + gain > next[state]!) {
          next[state] = value + gain;
          from[t]![state] = before;
        }
      };
      for (let age = 0; age < ages; age++) {
        const before = v * ages + age;
        if (t === 0 && age > 0) break;
        take(t === 0 ? before : Math.min(before + 1, grown[v]!), before, score[before]!);
      }
      if (t > 0)
        for (const [other, before] of grown.entries())
          if (other !== v) take(v * ages, before, score[before]! - CUT_COST);
    });
    score = next;
  }
  // A last shot cut short by the end would flash by, so prefer to end on a grown one.
  let state = 0;
  let best = -Infinity;
  for (let s = 0; s < states; s++) {
    const value = score[s]! - (s % ages === ages - 1 ? 0 : CUT_COST);
    if (value > best) [best, state] = [value, s];
  }
  const path: View[] = new Array<View>(steps);
  for (let t = steps - 1; t >= 0; t--) {
    path[t] = views[Math.floor(state / ages)]!;
    state = from[t]![state]!;
  }
  const shots: Shot[] = [];
  path.forEach((view, t) => {
    const last = shots.at(-1);
    const endMs = Math.min(durationMs, (t + 1) * STEP);
    if (last?.view === view) last.endMs = endMs;
    else shots.push({ startMs: t * STEP, endMs, view });
  });
  return shots.flatMap((shot) => relieve(shot, turns, views, settings));
}

/** Break up a long look at one speaker: the listener, then everyone, by turns, on their pauses. */
function relieve(
  shot: Shot,
  turns: readonly Turn[],
  views: readonly View[],
  { maxShotMs, reliefMs, minShotMs }: DirectorSettings,
): Shot[] {
  const { view } = shot;
  const others: View[] = [...views.filter((v) => v !== view && v !== "wide"), "wide"];
  if (view === "wide" || shot.endMs - shot.startMs <= maxShotMs) return [shot];
  // The gaps between the speaker's own turns read as breaths.
  const pauses = turns.map((t) => t.endMs).filter((ms) => ms > shot.startMs && ms < shot.endMs);
  const shots: Shot[] = [];
  let startMs = shot.startMs;
  for (let n = 0; shot.endMs - startMs > maxShotMs; n++) {
    const ideal = startMs + maxShotMs * 0.7;
    const near = pauses
      .filter((ms) => Math.abs(ms - ideal) < maxShotMs * 0.3)
      .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0];
    const at = Math.min(near ?? ideal, shot.endMs - reliefMs - minShotMs);
    shots.push(
      { startMs, endMs: at, view },
      { startMs: at, endMs: at + reliefMs, view: others[n % others.length]! },
    );
    startMs = at + reliefMs;
  }
  return [...shots, { startMs, endMs: shot.endMs, view }];
}
