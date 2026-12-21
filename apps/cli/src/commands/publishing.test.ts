// https://vitest.dev/api/
import { beforeAll, afterAll, expect, it } from "vitest";
import { ManualClock, type ActiveState, type HoldReason } from "@studio/core";
import {
  applyVideoEvent,
  getVideo,
  getBrandBySlug,
  ensureAccount,
  DEMO_BRAND_ID,
  listReviews,
  publishingPaused,
  saveArtifact,
} from "@studio/db";
import { createTestDb, createVideoAt, recordTestReview } from "@studio/db/testing";
import { createRuntime, type Runtime } from "@studio/workflows";
import { COMMANDS } from "./index";

let rt: Runtime;
beforeAll(async () => {
  rt = await createRuntime(
    {},
    { db: await createTestDb(), clock: new ManualClock("2026-12-01T00:00:00Z") },
  );
});
afterAll(() => rt.db.close());

async function command(
  name: string,
  args: string[] = [],
  values: Record<string, string | boolean> = {},
) {
  const output: string[] = [];
  const status = await COMMANDS.find((c) => c.name === name)!.run({
    args,
    rt,
    values,
    out: (text) => output.push(text),
    fail: (message) => {
      throw new Error(message);
    },
  });
  expect(status).toBe(0);
  return output.join("\n");
}
async function hold(state: ActiveState, reason: HoldReason = "awaiting_approval", review = false) {
  const id = await createVideoAt(rt.db, state);
  if (review) await recordTestReview(rt.db, id);
  await applyVideoEvent(
    rt.db,
    id,
    { type: "escalated", reason },
    { actor: "test", detail: "Read the evidence", at: rt.clock.now() },
  );
  return id;
}
it("lists exact actions, enforces the review gate and audits every operator transition", async () => {
  const topic = await hold("candidate");
  const blocked = await hold("packaged", "reviewer_unavailable");
  const rejected = await hold("candidate");
  const packaged = await hold("packaged", "review_exhausted", true);
  const inbox = await command("inbox");
  expect(inbox).toContain("approve " + topic);
  expect(inbox).toContain("Read the evidence");
  expect(inbox).toContain("reviewer_unavailable");
  expect(inbox).not.toContain("approve " + blocked);
  await expect(command("approve", [blocked])).rejects.toThrow();
  await expect(command("release", [blocked], { to: "reviewed" })).rejects.toThrow();
  await expect(command("reject", [rejected])).rejects.toThrow();
  expect(await command("approve", [topic])).toContain("approved");
  expect(await command("approve", [packaged])).toContain("reviewed");
  const reviews = await listReviews(rt.db, packaged);
  expect(reviews[1]).toMatchObject({
    packageArtifactId: reviews[0]!.packageArtifactId,
    reviewer: "operator",
    verdict: "pass",
  });
  await command("release", [blocked], { to: "rendered", note: "The title is misleading" });
  expect(
    (
      await rt.db.query(
        "SELECT detail FROM video_events WHERE video_id=$1 ORDER BY id DESC LIMIT 1",
        [blocked],
      )
    ).rows,
  ).toEqual([{ detail: "The title is misleading" }]);
  await command("reject", [rejected], { reason: "off brand" });
  expect(await getVideo(rt.db, rejected)).toMatchObject({
    state: "failed",
    stateDetail: "off brand",
  });
  const events = await rt.db.query(
    "SELECT event->>'type' AS kind,to_state FROM video_events WHERE actor='operator' ORDER BY id",
  );
  expect(events.rows).toEqual(
    ["approved", "reviewed", "rendered", "failed"].map((to_state) => ({
      kind: to_state === "failed" ? "rejected" : "human_released",
      to_state,
    })),
  );
});
it("refuses a replaced package through approval and release", async () => {
  const id = await hold("packaged", "awaiting_approval", true);
  await saveArtifact(rt.db, { videoId: id, kind: "package", content: {}, createdBy: "test" });
  await expect(command("approve", [id])).rejects.toThrow();
  await expect(command("release", [id], { to: "reviewed" })).rejects.toThrow();
  expect((await getVideo(rt.db, id))?.state).toBe("needs_human");
});
it("manages the switch, account report and brand autonomy without touching videos", async () => {
  const events = () => rt.db.query("SELECT id FROM video_events ORDER BY id");
  const before = await events();
  await command("kill-switch", ["on"]);
  expect(await command("kill-switch", ["status"])).toContain("on.");
  expect(await publishingPaused(rt.db)).toBe(true);
  await command("kill-switch", ["off"]);
  expect(await publishingPaused(rt.db)).toBe(false);
  const a = await ensureAccount(rt.db, DEMO_BRAND_ID, "youtube", "dry_run");
  await rt.publisher.checkHealth(a.id);
  expect(await command("accounts")).toMatch(
    /demo youtube dry_run.*active.*age 0d.*remaining 50.*2026-12-01/,
  );
  await command("autonomy", [], { brand: "demo", mode: "approve_flagged" });
  expect((await getBrandBySlug(rt.db, "demo"))?.autonomyMode).toBe("approve_flagged");
  await expect(command("autonomy", [], { brand: "demo", mode: "invalid" })).rejects.toThrow();
  expect(await events()).toEqual(before);
});
it.each([false, true])("prints independent 14-day totals with faults=%s", async (faults) => {
  const before = await rt.db.query("SELECT id FROM videos ORDER BY id");
  const report = await command("simulate", [], { days: "14", faults });
  expect(report).toMatch(/youtube +expected 14 +posted 14 +held 0 +missed 0 +doubled 0/);
  expect(report).toMatch(/instagram +expected 14 +posted 14 +held 0 +missed 0 +doubled 0/);
  if (faults) expect(report).toContain("recovered 4 held posts");
  expect(await rt.db.query("SELECT id FROM videos ORDER BY id")).toEqual(before);
});

it("lists a release for a held platform and leaves the confirmed peer untouched", async () => {
  const id = await createVideoAt(rt.db, "scheduled");
  for (const platform of ["instagram", "youtube"] as const) {
    const account = await ensureAccount(rt.db, DEMO_BRAND_ID, platform, "dry_run");
    await rt.db.query(
      `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,status,status_reason)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        account.id,
        platform,
        id + ":" + platform,
        rt.clock.now(),
        platform === "youtube" ? "confirmed" : "held",
        platform === "youtube" ? null : "auth",
      ],
    );
  }
  await applyVideoEvent(
    rt.db,
    id,
    { type: "publish_confirmed" },
    { actor: "publisher", at: rt.clock.now() },
  );
  expect(await command("inbox")).toContain("release " + id + " --platform instagram");
  await command("release", [id], { platform: "instagram" });
  expect(
    (
      await rt.db.query(
        "SELECT platform,status FROM publications WHERE video_id=$1 ORDER BY platform",
        [id],
      )
    ).rows,
  ).toEqual([
    { platform: "instagram", status: "scheduled" },
    { platform: "youtube", status: "confirmed" },
  ]);
  await expect(command("release", [id], { platform: "instagram" })).rejects.toThrow();
});
