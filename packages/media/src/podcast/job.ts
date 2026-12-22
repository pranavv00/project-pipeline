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

/** The editor's own refusals are written for people. A failed program's error is its command line. */
async function explain(error: unknown) {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  await writeFile(join(folder, "error.log"), stack ?? message).catch(() => {});
  if (error instanceof Error && "cmd" in error)
    return "Studio could not read this recording to the end. The file may be damaged or cut short.";
  return message.split("\n")[0]!.slice(0, 300);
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
  await report({ state: "failed", message: await explain(error) });
  // Listening and watching run side by side, so one can still be busy when the other fails.
  // The dashboard starts this as the leader of its own group; end all of it.
  try {
    process.kill(-process.pid, "SIGKILL");
  } catch {
    process.exit(1);
  }
}
