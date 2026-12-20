import {
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
  type Client,
} from "@temporalio/client";
import type { VideoId } from "@studio/core";
import {
  publishingWorkflowId,
  STUDIO_QUEUE,
  HEALTH_SCHEDULE_ID,
  LEARNING_SCHEDULE_ID,
  DISPATCH_SCHEDULE_ID,
} from "./ids";
import type { publishingWorkflow } from "./publishing-workflows";

// https://typescript.temporal.io/api/interfaces/client.WorkflowOptions
/** Join open runs, retry failures, and reopen completed work only on a dispatcher request. */
export async function startPublishing(client: Client, id: VideoId, resume = false) {
  const workflowId = publishingWorkflowId(id);
  try {
    return await client.workflow.start<typeof publishingWorkflow>("publishingWorkflow", {
      workflowId,
      taskQueue: STUDIO_QUEUE,
      args: [id],
      workflowIdConflictPolicy: "USE_EXISTING",
      workflowIdReusePolicy: resume ? "ALLOW_DUPLICATE" : "ALLOW_DUPLICATE_FAILED_ONLY",
    });
  } catch (error) {
    if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
    return client.workflow.getHandle<typeof publishingWorkflow>(workflowId);
  }
}

// https://typescript.temporal.io/api/interfaces/client.ScheduleSpec#intervals
/** Reconcile worker schedules without resetting a manual schedule pause. */
export async function syncPublishingSchedules(client: Client) {
  for (const [scheduleId, workflowType, every] of [
    [LEARNING_SCHEDULE_ID, "learningWorkflow", 3600000],
    [HEALTH_SCHEDULE_ID, "accountHealthWorkflow", 6 * 3600000],
    [DISPATCH_SCHEDULE_ID, "dispatchPublishingWorkflow", 60000],
  ] as const) {
    const action = {
      type: "startWorkflow" as const,
      workflowType,
      taskQueue: STUDIO_QUEUE,
      workflowId: scheduleId,
    };
    const spec = { intervals: [{ every }] };
    try {
      await client.schedule.create({ scheduleId, action, spec });
    } catch (e) {
      if (!(e instanceof ScheduleAlreadyRunning)) throw e;
      const handle = client.schedule.getHandle(scheduleId);
      const current = await handle.describe();
      if (
        current.action.workflowType === workflowType &&
        current.action.taskQueue === STUDIO_QUEUE &&
        current.spec.intervals?.length === 1 &&
        current.spec.intervals[0]?.every === every
      )
        continue;
      await handle.update((previous) => ({ ...previous, spec, action }));
    }
  }
}
