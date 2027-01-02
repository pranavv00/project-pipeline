import { z } from "zod";
import { directories, editStore, type Edit } from "./edits";

const Shot = z.object({
  startMs: z.number(),
  endMs: z.number(),
  /** Everyone, or one seat counted from the left. */
  view: z.union([z.literal("wide"), z.int().min(0)]),
});
export type Shot = z.infer<typeof Shot>;
const Done = z.object({
  durationMs: z.number(),
  shots: z.array(Shot),
  talkMs: z.array(z.number()),
});
type Done = z.infer<typeof Done>;
export type Podcast = Edit<object, Done>;

export const podcasts = editStore<object, Done>({
  noun: "podcast",
  job: "packages/media/src/podcast/job.ts",
  needs: "packages/media/src/podcast/render.ts",
  home: () => directories().podcastDir,
  env: () => ({ PODCAST_MODELS: process.env.PODCAST_MODELS }),
  asked: () => ({}),
  done: Done,
});
