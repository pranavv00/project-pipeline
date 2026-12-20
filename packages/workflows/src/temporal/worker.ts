import { fileURLToPath } from "node:url";
import { Worker, type NativeConnection } from "@temporalio/worker";
import type { Runtime } from "../runtime";
import { temporalActivities } from "./activities";
import { STUDIO_QUEUE } from "./ids";

/** Register Studio workflows and activities together on one namespace and queue. */
export function createStudioWorker(
  rt: Runtime,
  connection: NativeConnection,
  activities = temporalActivities(rt),
): Promise<Worker> {
  return Worker.create({
    connection,
    namespace: rt.config.temporal.namespace,
    taskQueue: STUDIO_QUEUE,
    // Bundle only the sandbox entry point. Never pull in the package barrel or Node I/O.
    // https://typescript.temporal.io/api/interfaces/worker.WorkerOptions#workflowspath
    workflowsPath: fileURLToPath(new URL("./workflows.ts", import.meta.url)),
    activities,
  });
}
