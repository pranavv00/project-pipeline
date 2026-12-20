import { syncResearchSchedules } from "./client";
import { Client, Connection } from "@temporalio/client";
import { syncPublishingSchedules } from "./publishing-client";
import { NativeConnection } from "@temporalio/worker";
import { createRuntime } from "../runtime";
import { createStudioWorker } from "./worker";
import { startAlertDelivery, telegramSink } from "../alerts";

const rt = await createRuntime(process.env);
const stopDelivery = startAlertDelivery(rt, telegramSink(process.env));
try {
  const connection = await NativeConnection.connect({ address: rt.config.temporal.address });
  try {
    const worker = await createStudioWorker(rt, connection);
    // https://typescript.temporal.io/api/classes/client.Connection#connect
    const schedules = await Connection.connect({ address: rt.config.temporal.address });
    try {
      const client = new Client({ connection: schedules, namespace: rt.config.temporal.namespace });
      await syncPublishingSchedules(client);
      await syncResearchSchedules(client, rt.db);
    } finally {
      await schedules.close();
    }
    // The SDK handles SIGINT and SIGTERM and drains the worker before run resolves.
    // https://typescript.temporal.io/api/interfaces/worker.RuntimeOptions#shutdownsignals
    await worker.run();
  } finally {
    await connection.close();
  }
} finally {
  await stopDelivery();
  await rt.close();
}
