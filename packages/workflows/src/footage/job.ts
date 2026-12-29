import { readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Language, LookId } from "@studio/core";
import { runJob } from "@studio/media/job";
import { z } from "zod";
import { quickEdit } from "./quick";
import { SPELLINGS_FILE, readSpellings } from "./words";

const Asked = z.object({ look: LookId.nullable(), language: Language, keep: LookId.optional() });

await runJob(async (folder, at) => {
  const { look, language, keep } = Asked.parse(
    JSON.parse(await readFile(join(folder, "clip.json"), "utf8")),
  );
  const spellings = await readSpellings(join(dirname(folder), SPELLINGS_FILE));
  const request = { language, keep, spellings, ...(look && { look }) };
  const edit = await quickEdit(
    join(folder, "source"),
    folder,
    join(folder, "edit.mp4"),
    request,
    at,
  );
  // The film is out. Its working copies would only take up the disk, but its words stay.
  for (const name of ["db", "objects", "chunks"])
    await rm(join(folder, name), { recursive: true, force: true });
  return edit;
});
// The database and the browser can hold the process open after the last status is written.
process.exit(0);
