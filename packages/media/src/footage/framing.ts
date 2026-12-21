import { FOOTAGE_SCHEMA_VERSION, FramingTrack, type Box, type AspectRatio } from "@studio/core";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { probe } from "../ffmpeg";
import { detectSilences, REEL_SETTINGS } from "./plan";

type Point = { x: number; y: number };
type Candidate = Point & { box: Box; activity: number };
const clamp = (n: number, max = 1) => Math.max(0, Math.min(max, n));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const centre = { x: 0.5, y: 0.5 };
const fps = 5;

// Model-free approximation. Find skin-coloured regions with two darker eye
// patches. Score lower-face changes during audible intervals, not body size.
function candidates(data: Buffer, previous: Buffer, w: number, h: number) {
  const size = w * h;
  const mask = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const u = data[size + i]!,
      v = data[2 * size + i]!;
    if (u >= 75 && u < 127 && v > 132 && v < 181 && v - u > 15 && data[i]! > 28) mask[i] = 1;
  }
  const faces: Candidate[] = [];
  for (let i = 0; i < size; i++) {
    if (!mask[i]) continue;
    const queue = [i];
    mask[i] = 0;
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    for (let j = 0; j < queue.length; j++) {
      const p = queue[j]!,
        x = p % w,
        y = Math.floor(p / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const q of [p - w, p + w, p - 1, p + 1]) {
        if (mask[q] && Math.abs((q % w) - x) <= 1) {
          mask[q] = 0;
          queue.push(q);
        }
      }
    }
    const width = x1 - x0 + 1,
      height = Math.min(y1 - y0 + 1, Math.round(width * 1.45));
    if (
      width < 9 ||
      height < width * 0.85 ||
      width > w * 0.85 ||
      queue.length < width * height * 0.32
    )
      continue;
    let left = 255,
      right = 255,
      sum = 0,
      mouth = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const p = (y0 + y) * w + x0 + x,
          luma = data[p]!;
        sum += luma;
        if (y > height * 0.18 && y < height * 0.55) {
          if (x > width * 0.12 && x < width * 0.45) left = Math.min(left, luma);
          if (x > width * 0.55 && x < width * 0.88) right = Math.min(right, luma);
        }
        if (y > height * 0.6 && y < height * 0.9 && x > width * 0.25 && x < width * 0.75)
          mouth += Math.abs(luma - previous[p]!);
      }
    if (Math.max(left, right) > sum / (width * height) - 22) continue;
    faces.push({
      x: (x0 + width / 2) / w,
      y: (y0 + height / 2) / h,
      box: { left: x0 / w, right: (x1 + 1) / w, top: y0 / h, bottom: (y0 + height) / h },
      activity: mouth / (width * height),
    });
  }
  return faces;
}

function motion(data: Buffer, previous: Buffer, w: number, h: number): Point | undefined {
  let x = 0,
    y = 0,
    total = 0;
  for (let i = Math.floor(h / 6) * w; i < w * h; i++) {
    const change = Math.max(0, Math.abs(data[i]! - previous[i]!) - 10);
    x += change * ((i % w) + 0.5);
    y += change * (Math.floor(i / w) + 0.5);
    total += change;
  }
  if (total > w * h * 0.1) return { x: x / total / w, y: y / total / h };
}

function inside(face: Box, crop: Box) {
  const x = (n: number) => clamp((n - crop.left) / (crop.right - crop.left));
  const y = (n: number) => clamp((n - crop.top) / (crop.bottom - crop.top));
  const box = {
    left: x(face.left),
    right: x(face.right),
    top: y(face.top),
    bottom: y(face.bottom),
  };
  return box.left < box.right && box.top < box.bottom ? box : null;
}

/** Track the most active speaking face, falling back to smoothed motion and then centre. */
export async function frameSpeaker(normalised: string, aspect: AspectRatio): Promise<FramingTrack> {
  const { width, height } = await probe(normalised);
  const scale = 128 / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const stride = w * h * 3;
  // The shared runner decodes stdout as UTF-8. Keep binary samples in memory only.
  const { stdout } = await promisify(execFile)(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-threads",
      "3",
      "-i",
      resolve(normalised),
      "-an",
      "-vf",
      "fps=" + fps + ",scale=" + w + ":" + h + ",format=yuv444p",
      "-f",
      "rawvideo",
      "-",
    ],
    { encoding: "buffer", timeout: 300000, killSignal: "SIGKILL", maxBuffer: stride * fps * 601 },
  );
  const quiet = await detectSilences(normalised, { ...REEL_SETTINGS, minSilenceMs: 150 });
  const tracks: { last: Candidate; end: number; score: number; samples: Map<number, Candidate> }[] =
    [];
  const moves: (Point | undefined)[] = [];
  let multiple = false;
  for (let n = 0; n + stride <= stdout.length; n += stride) {
    const index = n / stride,
      t = (index * 1000) / fps;
    const data = stdout.subarray(n, n + stride),
      prev = stdout.subarray(Math.max(0, n - stride), Math.max(0, n - stride) + stride);
    moves.push(motion(data, prev, w, h));
    const faces = candidates(data, prev, w, h);
    if (faces.length > 1) multiple = true;
    const audible =
      Array.isArray(quiet) && !quiet.some((r) => r.sourceStartMs <= t && t < r.sourceEndMs);
    for (const face of faces) {
      let track = tracks
        .filter((tr) => tr.end !== index && distance(tr.last, face) < 0.15)
        .sort((a, b) => distance(a.last, face) - distance(b.last, face))[0];
      if (!track) {
        track = { last: face, end: index, score: 0, samples: new Map() };
        tracks.push(track);
      }
      track.last = face;
      track.end = index;
      track.samples.set(index, face);
      track.score += 0.1 + (audible ? Math.min(6, face.activity) : 0);
    }
  }
  const best = tracks
    .filter((tr) => tr.samples.size >= Math.max(2, moves.length * 0.15))
    .sort((a, b) => b.score - a.score)[0];
  const detector = best ? "face" : moves.some(Boolean) ? "motion" : "centre";
  const ratio = ((aspect === "9:16" ? 9 / 16 : 16 / 9) * height) / width;
  const cw = Math.min(1, ratio),
    ch = Math.min(1, 1 / ratio);
  const keys: { sourceMs: number; crop: Box; face: Box | null }[] = [];
  // Reject isolated jumps (e.g. a hand touching the face) before smoothing.
  const detections = [...(best?.samples.entries() ?? [])];
  const filtered = new Map<number, Candidate>();
  for (const [i, [time]] of detections.entries()) {
    const window = detections.slice(Math.max(0, i - 2), i + 3).map(([, candidate]) => candidate);
    const axis = cw < 1 ? "x" : "y";
    window.sort((a, b) => a[axis] - b[axis]);
    filtered.set(time, window[Math.floor(window.length / 2)]!);
  }
  let face = filtered.values().next().value;
  let point: Point = face ?? moves.find(Boolean) ?? centre;
  for (let i = 0; i < Math.max(1, moves.length); i++) {
    face = filtered.get(i) ?? face;
    const target = face ?? moves[i] ?? point;
    point = { x: point.x * 0.4 + target.x * 0.6, y: point.y * 0.4 + target.y * 0.6 };
    const left = clamp(point.x - cw / 2, 1 - cw),
      top = clamp(point.y - ch / 2, 1 - ch);
    const last = keys.at(-1);
    if (
      last &&
      Math.abs(left - last.crop.left) < cw * 0.1 &&
      Math.abs(top - last.crop.top) < ch * 0.1
    )
      continue;
    const crop = { left, top, right: left + cw, bottom: top + ch };
    keys.push({ sourceMs: (i * 1000) / fps, crop, face: face ? inside(face.box, crop) : null });
  }
  return FramingTrack.parse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    aspect,
    sourceWidth: width,
    sourceHeight: height,
    detector,
    confidence: best
      ? ((multiple ? 0.4 : 0.7) * best.samples.size) / moves.length
      : detector === "motion"
        ? 0.3
        : 0,
    keys,
  });
}
