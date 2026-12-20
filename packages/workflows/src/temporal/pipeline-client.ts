import { WorkflowExecutionAlreadyStartedError, type Client } from "@temporalio/client";
import { getVideo, type Queryable } from "@studio/db";
import type { VideoId } from "@studio/core";
import { productionWorkflowId, START_ONCE, STUDIO_QUEUE } from "./ids";
import type { pipelineWorkflow } from "./pipeline-workflows";

// https://typescript.temporal.io/api/interfaces/client.WorkflowOptions
/** Join duplicate triggers. Supply the DB to resume a closed hold after an operator release. */
export async function startPipeline(client: Client, id: VideoId, db?: Queryable) {
  const workflowId = productionWorkflowId(id);
  try {
    return await client.workflow.start<typeof pipelineWorkflow>("pipelineWorkflow", {
      workflowId,
      taskQueue: STUDIO_QUEUE,
      args: [id],
      ...START_ONCE,
    });
  } catch (error) {
    if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
    const existing = client.workflow.getHandle<typeof pipelineWorkflow>(workflowId);
    if (!db || (await existing.describe()).status.name !== "COMPLETED") return existing;
    const previous = await existing.result();
    if (previous.state !== "needs_human") return existing;
    const video = await getVideo(db, id);
    if (!video || video.state === "needs_human" || video.state === "failed") return existing;
    return client.workflow.start<typeof pipelineWorkflow>("pipelineWorkflow", {
      workflowId,
      taskQueue: STUDIO_QUEUE,
      args: [id],
      workflowIdConflictPolicy: "USE_EXISTING",
      workflowIdReusePolicy: "ALLOW_DUPLICATE",
    });
  }
}
