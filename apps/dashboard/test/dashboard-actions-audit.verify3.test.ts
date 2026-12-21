// Third verification pass: dashboard server-action mode guards and state checks.
// https://vitest.dev/api/
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import {
  DEMO_BRAND_ID,
  ensureAccount,
  getAccount,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import type * as Runtime from "../src/runtime";
import { connectFake, pause } from "../src/actions";

let db: Db;
let mode: "dry_run" | "live" = "dry_run";
const clock = new ManualClock("2026-12-01T00:00:00Z");

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../src/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof Runtime>();
  return {
    ...actual,
    runtime: () => ({ db, mode, clock }),
    publisher: () => ({ checkHealth: vi.fn(() => Promise.resolve({})) }),
  };
});

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  mode = "dry_run";
  await db.exec("TRUNCATE accounts, alerts CASCADE");
  await setPublishingPaused(db, false, clock.now());
});
afterAll(() => db.close());

it("connectFake refuses when the dashboard runtime is in live mode", async () => {
  mode = "live";
  const form = new FormData();
  form.set("brand", DEMO_BRAND_ID);
  form.set("platform", "youtube");
  await expect(connectFake(form)).rejects.toThrow(/only in dry run/);
  expect((await db.query("SELECT 1 FROM accounts")).rows).toEqual([]);
});

it("pause refuses to pause an account belonging to the other publish mode", async () => {
  const liveAccount = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
  await db.query("UPDATE accounts SET status='active' WHERE id=$1", [liveAccount.id]);
  const form = new FormData();
  form.set("id", liveAccount.id);
  await expect(pause(form)).rejects.toThrow(/Account changed/);
  expect((await getAccount(db, liveAccount.id)).status).toBe("active");
});
