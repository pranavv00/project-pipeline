import type { Brand, Queryable } from "@studio/db";
import { listBrands } from "@studio/db";
import {
  ScheduleAlreadyRunning,
  ScheduleNotFoundError,
  WorkflowExecutionAlreadyStartedError,
  type Client,
  type WorkflowHandle,
} from "@temporalio/client";
import { z } from "zod";
import { researchScheduleId, researchWorkflowId, START_ONCE, STUDIO_QUEUE } from "./ids";
import type { researchWorkflow } from "./workflows";

/** Start an active brand's day, returning the existing handle on a duplicate. */
export async function startResearch(
  client: Client,
  brand: Pick<Brand, "id" | "paused">,
  day: string,
): Promise<WorkflowHandle<typeof researchWorkflow> | undefined> {
  if (brand.paused) return;
  const input = { brandId: brand.id, day: z.iso.date().parse(day) };
  const workflowId = researchWorkflowId(input);
  try {
    return await client.workflow.start<typeof researchWorkflow>("researchWorkflow", {
      workflowId,
      taskQueue: STUDIO_QUEUE,
      args: [input],
      ...START_ONCE,
    });
  } catch (error) {
    if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
    return client.workflow.getHandle<typeof researchWorkflow>(workflowId);
  }
}

/** Reconcile the daily research schedules at HH:mm in each brand's timezone. */
export async function syncResearchSchedules(client: Client, db: Queryable, localTime: string) {
  const time = z.iso.time({ precision: -1 }).parse(localTime);
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(3));
  for (const brand of await listBrands(db)) {
    const scheduleId = researchScheduleId(brand.id);
    const handle = client.schedule.getHandle(scheduleId);
    if (brand.paused) {
      try {
        await handle.delete();
      } catch (error) {
        if (!(error instanceof ScheduleNotFoundError)) throw error;
      }
      continue;
    }

    // A Schedule starts a workflow with a timestamped ID. Dispatch through the
    // same client as manual starts to enforce one ID per local calendar day.
    // https://docs.temporal.io/develop/typescript/workflows/schedules
    const spec = { calendars: [{ hour, minute }], timezone: brand.profile.timezone };
    const action = {
      type: "startWorkflow" as const,
      workflowType: "scheduledResearch",
      taskQueue: STUDIO_QUEUE,
      workflowId: scheduleId,
      args: [brand.id],
    };
    try {
      await client.schedule.create({ scheduleId, spec, action });
    } catch (error) {
      if (!(error instanceof ScheduleAlreadyRunning)) throw error;
      const current = await handle.describe();
      const calendars = current.spec.calendars;
      const calendar = calendars?.[0];
      if (
        current.spec.timezone === spec.timezone &&
        calendars?.length === 1 &&
        calendar?.hour[0]?.start === hour &&
        calendar.minute[0]?.start === minute &&
        current.action.workflowType === action.workflowType &&
        current.action.taskQueue === action.taskQueue &&
        current.action.args?.[0] === brand.id &&
        !current.state.paused
      )
        continue;
      await handle.update((previous) => ({
        ...previous,
        spec,
        action,
        state: { ...previous.state, paused: false },
      }));
    }
  }
}
