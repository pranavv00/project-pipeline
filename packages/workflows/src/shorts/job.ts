import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Language, LookId } from "@studio/core";
import { runJob } from "@studio/media/job";
import { z } from "zod";
import { makeShorts } from "./make";

const Asked = z.object({
  look: LookId.nullable(),
  language: Language,
  count: z.int().min(1).max(10),
  lengthSec: z.int().min(20).max(90),
});

await runJob(async (folder, at) => {
  const { look, ...asked } = Asked.parse(
    JSON.parse(await readFile(join(folder, "shorts.json"), "utf8")),
  );
  // All of it in one folder, which outlives a stopped run. The dashboard reads its progress.json,
  // because the status beside it only says which step the run is at.
  const made = join(folder, "shorts");
  await mkdir(made, { recursive: true });
  await makeShorts(
    join(folder, "source"),
    made,
    { ...asked, ...(look && { look }) },
    {
      onStep: at,
      onChange: async (now) => {
        await writeFile(join(made, "progress.next.json"), JSON.stringify(now));
        await rename(join(made, "progress.next.json"), join(made, "progress.json"));
      },
    },
  );
  return {};
});
// The database and the browser can hold the process open after the last status is written.
process.exit(0);
