import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { openEmbedded, runAsOwner } from "../src/client";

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

it("never lets another query run with the owner's role", async () => {
  const db = await openEmbedded(undefined, { appRole: true });
  try {
    await db.exec("CREATE ROLE studio_app");
    const user = async () => (await db.query<{ u: string }>("SELECT current_user AS u")).rows[0]!.u;
    expect(await user()).toBe("studio_app");
    let during!: Promise<string>;
    const owner = await runAsOwner(db, async (tx) => {
      during = user();
      await new Promise((later) => setTimeout(later, 50));
      return (await tx.query<{ u: string }>("SELECT current_user AS u")).rows[0]!.u;
    });
    expect(owner).not.toBe("studio_app");
    expect(await during).toBe("studio_app");
    await expect(runAsOwner(db, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(await user()).toBe("studio_app");
  } finally {
    await db.close();
  }
});
