import { join } from "node:path";
import {
  CutList,
  EditPlan,
  Transcript,
  detectSensitive,
  type Language,
  type LookId,
} from "@studio/core";
import { getLatestArtifact } from "@studio/db";
import { withRetries } from "../local";
import { createRuntime } from "../runtime";
import { createFootageActivities, type FootageOptions } from "./activities";
import { startFootage } from "./local";
import { editFootage } from "./orchestration";

export interface QuickEdit {
  /** The look it was made in, chosen by the operator or from what they say. */
  made: LookId;
  durationMs: number;
  removedMs: number;
  /** Subjects to think about before posting it. */
  sensitive: string[];
}

/**
 * Edit one clip the operator filmed and leave the film at `out`: the same cut, words, plan, render
 * and checks as a brand's filmed video, in a studio of its own inside `folder`. It touches no
 * brand, so nothing here can be scheduled or published. `onStep` counts from 0 through reading and
 * cutting, listening, drawing and checking.
 */
export async function quickEdit(
  file: string,
  folder: string,
  out: string,
  request: { look?: LookId; language?: Language },
  onStep: (step: number) => void = () => {},
  options: FootageOptions = {},
): Promise<QuickEdit> {
  const rt = await createRuntime({
    PUBLISH_MODE: "dry_run",
    STUDIO_EMBEDDED_DIR: join(folder, "db"),
    STUDIO_OBJECT_DIR: join(folder, "objects"),
  });
  try {
    const begun = await startFootage(rt, { brandSlug: "demo", file, own: true, ...request });
    if (!begun.ok) throw new Error(begun.refusal.detail);
    const { videoId } = begun;
    const acts = withRetries(
      createFootageActivities(rt, {
        cacheDir: join(folder, "chunks"),
        onStage: (line) => {
          if (line.startsWith("Cut:")) onStep(1);
          else if (line === "Plan check passed") onStep(2);
          else if (line.startsWith("Rendered ")) onStep(3);
        },
        ...options,
      }),
    );
    const result = await editFootage(
      {
        ...acts,
        // The hold is there so a person looks before a post goes out. Here nothing goes out, and the
        // person is told instead.
        prepare: (input) => acts.prepare({ ...input, checkSensitive: false }),
      },
      { videoId },
    );
    if (result.state === "needs_human")
      throw new Error(result.detail.replace("--language", "the language you chose"));
    const read = async (kind: "cut_list" | "edit_plan" | "transcript") =>
      (await getLatestArtifact(rt.db, videoId, kind))!.content;
    const cut = CutList.parse(await read("cut_list"));
    const { look } = EditPlan.parse(await read("edit_plan"));
    const said = Transcript.parse(await read("transcript"));
    const film = result.files[0]!;
    await rt.store.getToFile(film.storageKey, out);
    return {
      made: look.id,
      durationMs: film.durationMs,
      removedMs: cut.sourceDurationMs - cut.cutDurationMs,
      sensitive: detectSensitive(said.words.map((w) => w.roman).join(" ")),
    };
  } finally {
    await rt.close();
  }
}
