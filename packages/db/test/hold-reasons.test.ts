import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it, expect } from "vitest";
import { MIGRATIONS_DIR, openEmbedded } from "../src/index";

it("migrates legacy publication reasons and rejects unrecognized values", async () => {
  const db = await openEmbedded();
  try {
    await db.exec(`CREATE TABLE publications (id serial, status text DEFAULT 'scheduled', project text, status_reason text, slot_reason text NOT NULL DEFAULT 'legacy');
    INSERT INTO publications(status_reason,slot_reason) VALUES
      ('YouTube upload timed out; checking the channel before any retry','quota or rate limit'),
      ('Instagram token expired. Reconnect the account in Accounts.','next free with quota'),
      ('paused','displaced by priority'),(null,'operator');
    INSERT INTO publications(status) VALUES ('held')`);
    await db.exec(await readFile(join(MIGRATIONS_DIR, "0021_hold_reasons.sql"), "utf8"));
    expect(
      (await db.query("SELECT status_reason,slot_kind FROM publications ORDER BY id")).rows,
    ).toEqual([
      { status_reason: "unknown", slot_kind: "quota" },
      { status_reason: "auth", slot_kind: "slot" },
      { status_reason: "paused", slot_kind: "displaced" },
      { status_reason: null, slot_kind: "operator" },
      { status_reason: "unexplained", slot_kind: "legacy" },
    ]);
    await expect(
      db.exec("INSERT INTO publications(status_reason) VALUES ('invented')"),
    ).rejects.toThrow(/publication_hold_reason/);
    await expect(db.exec("UPDATE publications SET slot_kind='invented'")).rejects.toThrow(
      /publication_slot_kind/,
    );
  } finally {
    await db.close();
  }
});
