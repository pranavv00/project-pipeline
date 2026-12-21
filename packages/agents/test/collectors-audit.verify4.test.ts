import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import { getBrandBySlug, type Brand, type Db } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { collectors } from "../src/scout";

let db: Db;
let brand: Brand;
let dir: string;
const clock = new ManualClock("2026-12-21T05:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "collectors-verify4-"));
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
});

afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

describe("verify4 collectors: both-switches-off guarantee and target validation", () => {
  it("never invokes the worker for any collector when both COLLECTORS_ENABLED and brand opt-in are off", async () => {
    const dispatch = vi.fn(() => Promise.resolve([]));
    const offBrand: Brand = {
      ...brand,
      profile: {
        ...brand.profile,
        collectors: { instagram: false, x: false, linkedin: false, video: false },
      },
    };
    const service = collectors({ db, clock }, {}, dispatch, join(dir, "off"));
    expect(service.enabled).toBe(false);
    expect(service.sources).toEqual([]);
    for (const kind of ["instagram", "x", "linkedin", "video"] as const) {
      expect(service.reason(kind, offBrand)).toBeTruthy();
      await expect(
        service.run(kind, offBrand, "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      ).rejects.toThrow();
    }
    expect(dispatch).not.toHaveBeenCalled();
  });

  // BUG: collectors/index.ts:132-135 only validates `target` for `kind === "video"` (publicVideo).
  // Calling `service.run("linkedin", brand, "../../in/someone")` forwards the traversal string
  // straight to the worker without checking the company slug pattern enforced on BrandSources.
  it.fails("rejects path-traversal targets for linkedin in collectors().run()", async () => {
    const cookiePath = join(dir, "li-burner.json");
    await writeFile(cookiePath, JSON.stringify({ li_at: "synthetic" }));
    await chmod(cookiePath, 0o600);
    const dispatch = vi.fn(() => Promise.resolve([]));
    const onBrand: Brand = {
      ...brand,
      profile: {
        ...brand.profile,
        collectors: { linkedin: true },
      },
    };
    const service = collectors(
      { db, clock },
      { COLLECTORS_ENABLED: "true", LINKEDIN_BURNER_SESSION: cookiePath },
      dispatch,
      join(dir, "on"),
    );
    const err = await service.run("linkedin", onBrand, "../../in/someone").catch((e: unknown) => e);
    expect(String(err)).not.toMatch(/TypeError/);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
