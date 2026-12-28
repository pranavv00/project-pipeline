import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ffmpeg } from "@studio/media/ffmpeg";
import { DEMO_WORDS, makeClip, patternRenderer, placedTranscriber } from "./fixture";
import { quickEdit } from "./quick";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "quick-edit-"));
  await makeClip(join(dir, "clip.mp4"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const edit = (name: string, words: string, look?: "minimal" | "data", steps: number[] = []) =>
  quickEdit(
    join(dir, "clip.mp4"),
    join(dir, name),
    join(dir, name + ".mp4"),
    { language: "hinglish", ...(look && { look }) },
    (step) => steps.push(step),
    {
      transcriber: placedTranscriber(words, join(dir, name + ".json")),
      reelRenderer: patternRenderer,
    },
  );

it("leaves a finished film in the look asked for, and names a sensitive subject", async () => {
  const steps: number[] = [];
  const made = await edit(
    "whole",
    DEMO_WORDS.replace("Yahi sach", "Election sach"),
    "minimal",
    steps,
  );
  expect(made).toMatchObject({ made: "minimal", sensitive: ["election"] });
  expect(made.removedMs).toBeGreaterThan(500);
  expect(steps).toEqual([1, 2, 3]);
  await ffmpeg(["-v", "error", "-xerror", "-i", join(dir, "whole.mp4"), "-f", "null", "-"]);
}, 180_000);

it("says what a look needs when the speech does not have it", async () => {
  const words =
    "Kya aap jaante hain kitna paisa bacha hai? Bahut saara rupaya. Yahi sach hai, aur yahi sabse bada sawaal hai.";
  await expect(edit("unfit", words, "data")).rejects.toThrow("The data look needs a number");
}, 180_000);
