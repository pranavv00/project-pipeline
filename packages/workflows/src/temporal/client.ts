import type { Brand, Queryable } from "@studio/db";
import { listBrands } from "@studio/db";
import {
  Client,
  Connection,
  ScheduleAlreadyRunning,
  ScheduleNotFoundError,
  WorkflowExecutionAlreadyStartedError,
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
export async function syncResearchSchedules(client: Client, db: Queryable, localTime?: string) {
  const brands = await listBrands(db);
  const ids = new Set(brands.map((b) => researchScheduleId(b.id)));
  for await (const entry of client.schedule.list()) {
    if (/^daily-research:[0-9a-f-]{36}$/.test(entry.scheduleId) && !ids.has(entry.scheduleId)) {
      await removeSchedule(client, entry.scheduleId);
    }
  }
  for (const brand of brands) {
    const time = z.iso.time({ precision: -1 }).parse(localTime ?? brand.profile.dailyStartTime);
    const hour = Number(time.slice(0, 2));
    const minute = Number(time.slice(3));

    const scheduleId = researchScheduleId(brand.id);
    const handle = client.schedule.getHandle(scheduleId);
    if (brand.paused) {
      await removeSchedule(client, scheduleId);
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

async function removeSchedule(client: Client, id: string) {
  try {
    await client.schedule.getHandle(id).delete();
  } catch (error) {
    if (!(error instanceof ScheduleNotFoundError)) throw error;
  }
}

// https://typescript.temporal.io/api/interfaces/client.ScheduleHandle#describe
/** Show the server calendar and next occurrence, including drift from the profile. */
export async function dailyStatus(client: Client, db: Queryable) {
  const lines: string[] = [];
  for (const brand of await listBrands(db)) {
    const { dailyStartTime, timezone } = brand.profile;
    const desired = brand.paused ? "paused" : dailyStartTime + " " + timezone;
    try {
      const { spec, state, info } = await client.schedule
        .getHandle(researchScheduleId(brand.id))
        .describe();
      const calendar = spec.calendars?.[0];
      const time = [calendar?.hour[0]?.start, calendar?.minute[0]?.start]
        .map((n) => String(n ?? "?").padStart(2, "0"))
        .join(":");
      const actual = time + " " + spec.timezone;
      const next = state.paused ? undefined : info.nextActionTimes[0];
      lines.push(
        [
          brand.slug,
          actual,
          state.paused ? "schedule paused" : "active",
          "next " + (next?.toISOString() ?? "—"),
          desired === actual ? "" : "profile " + desired,
        ]
          .filter(Boolean)
          .join("  "),
      );
    } catch (error) {
      if (!(error instanceof ScheduleNotFoundError)) throw error;
      lines.push(brand.slug + "  unscheduled  " + desired + "  next —");
    }
  }
  return lines;
}

/** Connect only for the duration of a CLI schedule operation. */
export async function manageSchedules(
  db: Queryable,
  config: { address: string; namespace: string },
  sync: boolean,
) {
  const connection = await Connection.connect({ address: config.address });
  try {
    const client = new Client({ connection, namespace: config.namespace });
    if (sync) await syncResearchSchedules(client, db);
    return await dailyStatus(client, db);
  } finally {
    await connection.close();
  }
}
