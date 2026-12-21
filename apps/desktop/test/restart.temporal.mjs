import process from "node:process";
import { URL } from "node:url";
// https://typescript.temporal.io/api/interfaces/client.WorkflowHandle#fetchhistory
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startTemporal } from "../shell/lifecycle.mjs";

const requireWorkflow = createRequire(
  new URL("../../../packages/workflows/package.json", import.meta.url),
);
const { Client, Connection } = requireWorkflow("@temporalio/client");
const { Worker, NativeConnection } = requireWorkflow("@temporalio/worker");
const { startPublishing } = requireWorkflow("@studio/workflows");

test(
  "publishing resumes the same sleeping run after a complete server and worker restart",
  { timeout: 90000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-relaunch-"));
    let scheduled = 0,
      advanced = 0,
      runId;
    const activities = {
      publishingWait: async () => {},
      scheduleVideo: async () => {
        scheduled++;
        return {
          now: 0,
          state: "scheduled",
          destinations: [
            { platform: "youtube", status: "scheduled", slot: 5000, check: 5000, reason: null },
          ],
        };
      },
      advancePublication: async () => {
        advanced++;
        return { now: 5000, state: "published", destinations: [] };
      },
    };
    const { code } = await requireWorkflow("@temporalio/worker").bundleWorkflowCode({
      workflowsPath: requireWorkflow.resolve("./src/temporal/workflows.ts"),
    });
    async function session(restart) {
      const sidecar = await startTemporal(
        process.env.TEMPORAL_CLI ||
          join(
            import.meta.dirname,
            "../out/bin",
            process.platform === "win32" ? "temporal.exe" : "temporal",
          ),
        dir,
      );
      const options = { address: sidecar.address };
      let native, connection;
      try {
        native = await NativeConnection.connect(options);
        connection = await Connection.connect(options);
        const client = new Client({ connection });
        const worker = await Worker.create({
          connection: native,
          workflowBundle: { code },
          taskQueue: "studio",
          activities,
        });
        await worker.runUntil(async () => {
          const handle = await startPublishing(client, "00000000-0000-4000-8000-000000000001");
          const id = (await handle.describe()).runId;
          if (restart) {
            assert.equal(id, runId);
            assert.equal((await handle.result()).state, "published");
            return;
          }
          runId = id;
          for (let attempt = 0; attempt < 80; attempt++) {
            if ((await handle.fetchHistory()).events.some((e) => e.timerStartedEventAttributes)) {
              assert.equal(advanced, 0);
              return;
            }
            await delay(50);
          }
          assert.fail("No durable slot timer");
        });
      } finally {
        await connection?.close();
        await native?.close();
        await sidecar.stop();
      }
    }
    try {
      await session(false);
      await session(true);
      assert.equal(scheduled, 1);
      assert.equal(advanced, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
