import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import ort from "onnxruntime-node";
import { processLimitMs } from "../footage/process";
import type { Face, Frame, Motion } from "./seats";

const INPUT = 640;
const SAMPLES = 60;

/** Read raw pixels from one FFmpeg run. */
async function pixels(durationMs: number, args: string[]) {
  const { stdout } = await promisify(execFile)(
    "ffmpeg",
    ["-hide_banner", "-nostdin", "-v", "error", ...args, "-f", "rawvideo", "-"],
    {
      encoding: "buffer",
      timeout: processLimitMs(durationMs),
      killSignal: "SIGKILL",
      maxBuffer: 1 << 30,
    },
  );
  return stdout;
}

/** Faces in frames spread evenly over the recording. */
export async function findFaces(
  file: string,
  durationMs: number,
  frame: Frame,
  model: string,
): Promise<Face[][]> {
  const session = await ort.InferenceSession.create(model, { intraOpNumThreads: 4 });
  const scale = INPUT / Math.max(frame.width, frame.height);
  const frames: Face[][] = [];
  try {
    for (let i = 0; i < SAMPLES; i++) {
      const at = ((i + 0.5) / SAMPLES) * (durationMs / 1000);
      const raw = await pixels(60_000, [
        ...["-ss", at.toFixed(3), "-i", resolve(file), "-frames:v", "1", "-vf"],
        `scale=${INPUT}:${INPUT}:force_original_aspect_ratio=decrease,pad=${INPUT}:${INPUT}:0:0,format=bgr24`,
      ]);
      if (raw.length === INPUT * INPUT * 3) frames.push(await detect(session, raw, scale));
    }
  } finally {
    await session.release();
  }
  return frames;
}

/** YuNet: scores, boxes and five landmarks on three grids. */
async function detect(session: ort.InferenceSession, raw: Buffer, scale: number): Promise<Face[]> {
  const area = INPUT * INPUT;
  const planes = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) for (let c = 0; c < 3; c++) planes[c * area + i] = raw[i * 3 + c]!;
  const out = await session.run({ input: new ort.Tensor("float32", planes, [1, 3, INPUT, INPUT]) });
  const read = (name: string) => out[name]!.data as Float32Array;
  const unit = (n: number) => Math.min(1, Math.max(0, n));
  const found: (Face & { score: number })[] = [];
  for (const stride of [8, 16, 32]) {
    const side = INPUT / stride;
    const [cls, obj] = [read(`cls_${stride}`), read(`obj_${stride}`)];
    const [box, points] = [read(`bbox_${stride}`), read(`kps_${stride}`)];
    for (let i = 0; i < side * side; i++) {
      const score = Math.sqrt(unit(cls[i]!) * unit(obj[i]!));
      if (score < 0.6) continue;
      const [column, row] = [i % side, Math.floor(i / side)];
      const place = (offset: number, cell: number) => ((offset + cell) * stride) / scale;
      const corner = (n: number, cell: number) => place(points[i * 10 + n]!, cell);
      found.push({
        score,
        x: place(box[i * 4]!, column),
        y: place(box[i * 4 + 1]!, row),
        width: (Math.exp(box[i * 4 + 2]!) * stride) / scale,
        height: (Math.exp(box[i * 4 + 3]!) * stride) / scale,
        mouth: {
          x: (corner(6, column) + corner(8, column)) / 2,
          y: (corner(7, row) + corner(9, row)) / 2,
        },
      });
    }
  }
  const faces: Face[] = [];
  for (const { score: _, ...face } of found.sort((a, b) => b.score - a.score))
    if (
      !faces.some(
        (f) => Math.abs(f.x - face.x) < f.width / 2 && Math.abs(f.y - face.y) < f.height / 2,
      )
    )
      faces.push(face);
  return faces;
}

const FPS = 10;
const TILE = 32;

/** How much each mouth moves over the recording, less how much the brow above it moves. */
export async function mouthMotion(
  file: string,
  durationMs: number,
  seats: readonly Face[],
): Promise<Motion> {
  const regions = seats.flatMap(({ x, y, width, height, mouth }) => [
    { x: mouth.x, y: mouth.y + height * 0.03, width: width * 0.6, height: height * 0.32 },
    { x, y: y - height * 0.2, width: width * 0.6, height: height * 0.32 },
  ]);
  const names = regions.map((_, i) => `s${i}`);
  const graph = [
    `[0:v:0]fps=${FPS},format=gray,split=${regions.length}${names.map((n) => `[${n}]`).join("")}`,
    ...regions.map((r, i) => {
      const at = [
        r.width,
        r.height,
        Math.max(0, r.x - r.width / 2),
        Math.max(0, r.y - r.height / 2),
      ];
      return `[s${i}]crop=${at.map(Math.round).join(":")},scale=${TILE}:${TILE}:flags=area[t${i}]`;
    }),
    `${regions.map((_, i) => `[t${i}]`).join("")}hstack=inputs=${regions.length}[v]`,
  ].join(";");
  const raw = await pixels(durationMs, [
    ...["-i", resolve(file), "-filter_complex", graph, "-map", "[v]", "-pix_fmt", "gray"],
  ]);
  const row = TILE * regions.length;
  const size = row * TILE;
  const count = Math.floor(raw.length / size);
  const change = (region: number, frame: number) => {
    let sum = 0;
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const at = frame * size + y * row + region * TILE + x;
        sum += Math.abs(raw[at]! - raw[at - size]!);
      }
    return sum / (TILE * TILE);
  };
  return {
    fps: FPS,
    seats: seats.map((_, seat) =>
      Array.from({ length: count }, (_, i) =>
        i === 0 ? 0 : Math.max(0, change(seat * 2, i) - change(seat * 2 + 1, i)),
      ),
    ),
  };
}
