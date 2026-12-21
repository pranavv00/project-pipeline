import { fork } from "node:child_process";
import type { RenderInput } from "@studio/core";

export type Job =
  | { kind: "bundle"; directory: string }
  | { kind: "video" | "still"; input: RenderInput; index: number; output: string; frame?: number }
  | { kind: "close" };
export interface Renderer {
  run(job: Job): Promise<void>;
  kill(): void;
}

/** Create a supervised Remotion session for one production attempt. */
// A stalled browser cannot enforce its own deadline. Supervise it from the
// parent, including Chrome (Remotion starts it in a separate process group).
// https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options
export function remotionRenderer(): Renderer {
  const worker = fork(new URL("./worker.ts", import.meta.url), [], {
    execArgv: ["--import", "tsx"],
    detached: true,
  });
  let pending: { resolve: () => void; reject: (error: Error) => void } | undefined;
  let exited = false;
  const children = new Set<number>();
  function stopGroup(pid: number) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already exited or part of the worker group */
    }
  }
  worker.on("message", (error: string | null | number) => {
    if (typeof error === "number") {
      if (error > 0) children.add(error);
      else children.delete(-error);
      return;
    }
    if (error) pending?.reject(new Error(error));
    else pending?.resolve();
    pending = undefined;
  });
  worker.on("error", (error) => pending?.reject(error));
  worker.on("exit", (code, signal) => {
    exited = true;
    children.forEach(stopGroup);
    pending?.reject(new Error("Render worker exited " + (signal ?? code)));
  });
  return {
    run(job) {
      return new Promise<void>((resolve, reject) => {
        if (exited || pending) return reject(new Error("Render worker unavailable"));
        pending = { resolve, reject };
        worker.send(job);
      });
    },
    kill() {
      if (exited || !worker.pid) return;
      children.forEach(stopGroup);
      stopGroup(worker.pid);
      worker.kill("SIGKILL");
    },
  };
}
