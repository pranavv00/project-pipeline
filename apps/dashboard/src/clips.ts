import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Language, LookId } from "@studio/core";
import { directories, EditError, editStore, root, type Edit } from "./edits";

export interface Asked {
  /** null lets Studio choose from what is said. */
  look: LookId | null;
  language: Language;
}
interface Done {
  made: LookId;
  durationMs: number;
  removedMs: number;
  sensitive: string[];
}
export type Clip = Edit<Asked, Done>;

const MODEL = "ggml-large-v3-turbo.bin";
/** The speech model, where whisper.cpp keeps it or in Studio's own folder. */
const speechModel = () =>
  [
    process.env.WHISPER_MODEL,
    join(homedir(), ".cache/whisper.cpp", MODEL),
    join(root(), ".studio/models", MODEL),
  ].find((file) => file && existsSync(file));

export const clips = editStore<Asked, Done>({
  noun: "clip",
  job: "packages/workflows/src/footage/job.ts",
  needs: "packages/render/src/reel/composition.tsx",
  home: () => directories().clipDir,
  env: () => ({ WHISPER_MODEL: speechModel() }),
  asked: ({ look = null, language = "hinglish" }) => {
    const chosen = {
      look: LookId.nullable().safeParse(look),
      language: Language.safeParse(language),
    };
    if (!chosen.look.success || !chosen.language.success)
      throw new EditError("Studio does not know that look or language.");
    return { look: chosen.look.data, language: chosen.language.data };
  },
  missing: () =>
    speechModel()
      ? null
      : `The clip editor listens with a speech model that is not on this computer yet. Put ${MODEL} in Studio's .studio/models folder.`,
  remakes: true,
});
