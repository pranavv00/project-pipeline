// Runs one edit in its own process, so the dashboard never loads the models or the renderer.
//   node --import tsx <a job file> <folder>
// The folder holds `source`; the edit leaves `edit.mp4` and this keeps `status.json` current.
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The editor's own refusals are written for people. A failed program's error is its command line. */
async function explain(folder: string, error: unknown) {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  await writeFile(join(folder, "error.log"), stack ?? message).catch(() => {});
  if (error instanceof Error && "cmd" in error)
    return "Studio could not read this recording to the end. The file may be damaged or cut short.";
  return message.split("\n")[0]!.slice(0, 300);
}

/** `work` reports each step it reaches, counted from 0, and answers with what the screen shows. */
export async function runJob(
  work: (folder: string, at: (step: number) => void) => Promise<object>,
) {
  const folder = process.argv[2]!;
  const startedAt = new Date().toISOString();
  let reports = Promise.resolve();
  /** Readers never see half a status: it is written beside the old one, then takes its name. */
  const report = (status: object) => {
    reports = reports.then(async () => {
      const next = join(folder, "status.next.json");
      await writeFile(next, JSON.stringify(status));
      await rename(next, join(folder, "status.json"));
    });
    return reports;
  };
  const at = (step: number) => void report({ state: "working", step, pid: process.pid, startedAt });
  at(0);
  try {
    const result = await work(folder, at);
    await report({ state: "done", ...result });
  } catch (error) {
    await report({ state: "failed", message: await explain(folder, error) });
    // Parts of an edit run side by side, so one can still be busy when another fails.
    // The dashboard starts this as the leader of its own group; end all of it.
    try {
      process.kill(-process.pid, "SIGKILL");
    } catch {
      process.exit(1);
    }
  }
}
