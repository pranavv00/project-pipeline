import { NativeConnection } from "@temporalio/worker";
import { createRuntime } from "../runtime";
import { createStudioWorker } from "./worker";

const rt = await createRuntime(process.env);
try {
  const connection = await NativeConnection.connect({ address: rt.config.temporal.address });
  try {
    const worker = await createStudioWorker(rt, connection);
    // The SDK handles SIGINT and SIGTERM and drains the worker before run resolves.
    // https://typescript.temporal.io/api/interfaces/worker.RuntimeOptions#shutdownsignals
    await worker.run();
  } finally {
    await connection.close();
  }
} finally {
  await rt.close();
}
