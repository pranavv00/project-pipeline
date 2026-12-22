// Edits one uploaded podcast in its own process, so the dashboard never loads the native models.
//   node --import tsx job.ts <folder>
// The folder holds `source`; this leaves `edit.mp4` and keeps `status.json` current.
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { editPodcast } from "./index";

const folder = process.argv[2]!;
const startedAt = new Date().toISOString();

/** Readers never see half a status: it is written beside the old one, then takes its name. */
async function report(status: object) {
  const next = join(folder, "status.next.json");
  await writeFile(next, JSON.stringify(status));
  await rename(next, join(folder, "status.json"));
}

let step = 0;
let reports = Promise.resolve();
const working = () => {
  const now = step;
  reports = reports.then(() =>
    report({ state: "working", step: now, pid: process.pid, startedAt }),
  );
};
working();
try {
  const edit = await editPodcast(join(folder, "source"), join(folder, "edit.mp4"), {
    onStage: () => {
      step++;
      working();
    },
  });
  await reports;
  await report({ state: "done", ...edit });
} catch (error) {
  await reports;
  const [message = ""] = (error instanceof Error ? error.message : String(error)).split("\n");
  await report({ state: "failed", message: message.slice(0, 300) });
  process.exitCode = 1;
}
