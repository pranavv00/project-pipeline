import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { openEmbedded } from "../src/client";

it("refuses a second opener and reclaims a dead process's lock", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio-lock-"));
  const dir = join(root, "db");
  try {
    const holder = await openEmbedded(dir);
    try {
      await expect(openEmbedded(dir)).rejects.toThrow(
        new RegExp("PID " + process.pid + ".*Stop.*DATABASE_URL"),
      );
    } finally {
      await holder.close();
    }
    // Exit without close, leaving a real stale marker.
    const client = new URL("../src/client.ts", import.meta.url).href;
    execFileSync(process.execPath, [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import { openEmbedded } from ${JSON.stringify(client)};
       await openEmbedded(process.argv[1]); process.exit(0);`,
      dir,
    ]);
    const next = await openEmbedded(dir);
    await next.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
