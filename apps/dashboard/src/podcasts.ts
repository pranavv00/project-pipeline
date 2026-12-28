import { directories, editStore, type Edit } from "./edits";

export interface Shot {
  startMs: number;
  endMs: number;
  /** Everyone, or one seat counted from the left. */
  view: "wide" | number;
}
interface Done {
  durationMs: number;
  shots: Shot[];
  talkMs: number[];
}
export type Podcast = Edit<object, Done>;

export const podcasts = editStore<object, Done>({
  noun: "podcast",
  job: "packages/media/src/podcast/job.ts",
  needs: "packages/media/src/podcast/render.ts",
  home: () => directories().podcastDir,
  env: () => ({ PODCAST_MODELS: process.env.PODCAST_MODELS }),
  asked: () => ({}),
});
