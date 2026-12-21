import { probe } from "../ffmpeg";
import { direct, type Shot } from "./director";
import { whoSpeaksWhen } from "./listen";
import { findFaces, mouthMotion } from "./look";
import { podcastModels } from "./models";
import { renderPodcast } from "./render";
import { cropFor, findSeats, matchVoices } from "./seats";

const LONGEST_MS = 3 * 3600_000;

export interface PodcastEdit {
  durationMs: number;
  shots: Shot[];
  /** How long each seat talked, from left to right. */
  talkMs: number[];
}

/** Cut one fixed wide recording of a conversation so the picture follows whoever talks. */
export async function editPodcast(
  file: string,
  output: string,
  { people = 2, onStage = () => {} }: { people?: number; onStage?: (line: string) => void } = {},
): Promise<PodcastEdit> {
  const info = await probe(file);
  if (!info.videoCodec || !info.audioCodec)
    throw new Error("The podcast needs both a picture and sound");
  if (info.durationMs < 10_000 || info.durationMs > LONGEST_MS)
    throw new Error("The podcast must be between 10 seconds and 3 hours long");
  // A phone video stored sideways is turned upright when it is read.
  const sideways = info.aspectRatio < 1 !== info.width < info.height;
  const frame = sideways ? { width: info.height, height: info.width } : info;
  const models = await podcastModels();
  onStage("Finding the people in the picture");
  const seats = findSeats(await findFaces(file, info.durationMs, frame, models.faces), people);
  onStage("Listening for who speaks when, and watching whose mouth moves");
  const [turns, motion] = await Promise.all([
    whoSpeaksWhen(file, info.durationMs, people, models),
    mouthMotion(file, info.durationMs, seats),
  ]);
  if (!turns.length) throw new Error("There is no speech in this recording");
  const seatOf = matchVoices(turns, motion, people);
  const shots = direct(turns, seatOf, info.durationMs);
  onStage(`Cutting ${shots.length} shots`);
  const crops = seats.map((_, i) => cropFor(seats, i, frame));
  await renderPodcast(file, shots, crops, output);
  const talkMs = seats.map((_, seat) =>
    turns
      .filter((t) => seatOf[t.speaker] === seat)
      .reduce((sum, t) => sum + t.endMs - t.startMs, 0),
  );
  return { durationMs: info.durationMs, shots, talkMs };
}
export type { Shot } from "./director";
