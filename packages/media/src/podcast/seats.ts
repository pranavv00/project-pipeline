import type { Turn } from "./director";

/** A face in one frame, in source pixels. `mouth` is the centre of the lips. */
export interface Face {
  x: number;
  y: number;
  width: number;
  height: number;
  mouth: { x: number; y: number };
}
export interface Frame {
  width: number;
  height: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

/**
 * Where people sit, from left to right, given the faces of frames sampled across the recording.
 * It refuses a picture that is not one fixed shot of `people` people.
 */
export function findSeats(frames: readonly (readonly Face[])[], people: number): Face[] {
  const seats: Face[][] = [];
  for (const face of frames.flat()) {
    const seat = seats.find((s) => {
      const near = s[0]!;
      return (
        Math.abs(near.x - face.x) < near.width * 0.9 &&
        Math.abs(near.y - face.y) < near.height * 0.9
      );
    });
    if (seat) seat.push(face);
    else seats.push([face]);
  }
  const steady = seats.filter((s) => s.length >= frames.length * 0.6);
  if (steady.length !== people)
    throw new Error(
      `The picture must be one fixed wide shot with ${people} faces in view. ` +
        `${steady.length} ${steady.length === 1 ? "face stays" : "faces stay"} in place through this recording.`,
    );
  return steady
    .map((s) => ({
      x: median(s.map((f) => f.x)),
      y: median(s.map((f) => f.y)),
      width: median(s.map((f) => f.width)),
      height: median(s.map((f) => f.height)),
      mouth: { x: median(s.map((f) => f.mouth.x)), y: median(s.map((f) => f.mouth.y)) },
    }))
    .sort((a, b) => a.x - b.x);
}

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** From the middle of a face to the end of a shoulder, in face widths. */
const SHOULDER = 1.3;

/** A 16:9 picture of one person, eyes in the upper third, with the neighbour kept out of it. */
export function cropFor(seats: readonly Face[], index: number, frame: Frame): Rect {
  const face = seats[index]!;
  const before = seats[index - 1];
  const after = seats[index + 1];
  const left = before ? before.x + before.width * SHOULDER : 0;
  const right = after ? after.x - after.width * SHOULDER : frame.width;
  // Three and a half faces tall, and never blown up more than about two and a half times.
  const wanted = Math.max(face.height * 3.5, frame.height * 0.42);
  // People close together get a tighter picture, but never tighter than head and shoulders.
  const room = Math.max(((right - left) * 9) / 16, face.height * 2.4);
  const height = even(Math.min(wanted, room, frame.height, (frame.width * 9) / 16));
  const width = even((height * 16) / 9);
  const between = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);
  // Slide off centre rather than show the neighbour, as long as the face stays inside.
  const centred = between(face.x - width / 2, left, Math.max(left, right - width));
  return {
    x: even(between(centred, 0, frame.width - width)),
    y: Math.floor(between(face.y - height * 0.42, 0, frame.height - height) / 2) * 2,
    width,
    height,
  };
}

/** How much each mouth moves, one list per seat, sampled at `fps`. */
export interface Motion {
  fps: number;
  seats: readonly (readonly number[])[];
}

/**
 * Which seat each voice comes from: `result[speaker]` is a seat. A mouth moves more while its
 * own voice talks than while another does. It throws when the best match is no clear winner.
 */
export function matchVoices(turns: readonly Turn[], motion: Motion, people: number): number[] {
  const length = motion.seats[0]?.length ?? 0;
  const alone = new Int8Array(length).fill(-1);
  for (const { speaker, startMs, endMs } of turns)
    for (
      let i = Math.ceil((startMs * motion.fps) / 1000);
      i < Math.min(length, (endMs * motion.fps) / 1000);
      i++
    )
      alone[i] = alone[i] === -1 ? speaker : -2;
  const gain = Array.from({ length: people }, (_, speaker) =>
    motion.seats.map((levels) => {
      const scale = levels.reduce((sum, n) => sum + n, 0) / length || 1;
      let [on, onCount, off, offCount] = [0, 0, 0, 0];
      levels.forEach((level, i) => {
        if (alone[i] === speaker) [on, onCount] = [on + level, onCount + 1];
        else if (alone[i]! >= 0) [off, offCount] = [off + level, offCount + 1];
      });
      return (on / (onCount || 1) - off / (offCount || 1)) / scale;
    }),
  );
  const ranked = orders(people)
    .map((order) => ({ order, score: order.reduce((sum, seat, s) => sum + gain[s]![seat]!, 0) }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = ranked;
  if (!best || (next && best.score - next.score < 0.15))
    throw new Error(
      "I cannot tell which voice belongs to which face. Both mouths must be in view.",
    );
  return best.order;
}

function orders(count: number): number[][] {
  if (count === 0) return [[]];
  return orders(count - 1).flatMap((rest) =>
    Array.from({ length: count }, (_, at) => [...rest.slice(0, at), count - 1, ...rest.slice(at)]),
  );
}
