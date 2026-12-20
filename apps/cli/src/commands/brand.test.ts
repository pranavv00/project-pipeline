import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getBrandBySlug } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { createRuntime } from "@studio/workflows";
import { makeBrandCommand } from "./brand";

it("adds validated brands, creates notes and leaves autonomy to the autonomy command", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio-brand-"));
  const db = await createTestDb();
  try {
    const rt = await createRuntime({}, { db });
    const command = makeBrandCommand(root);
    const file = join(root, "brand.json");
    const profile = (await getBrandBySlug(db, "demo"))!.profile;
    const brand = {
      slug: "daily",
      name: "Daily",
      language: "hi",
      styles: ["news-in-24-hours"],
      profile,
    };
    const run = async (args: string[], values = {}) => {
      const lines: string[] = [];
      const code = await command.run({
        args,
        values,
        rt,
        out: (line) => lines.push(line),
        fail(message) {
          lines.push(message);
          return 1;
        },
      });
      return { code, text: lines.join("\n") };
    };
    const add = async (data: unknown) => {
      await writeFile(file, JSON.stringify(data));
      return run(["add", file]);
    };
    const invalid = await add({ ...brand, profile: { ...profile, niche: "" } });
    expect(invalid.code).toBe(1);
    expect(invalid.text).toContain("niche");
    expect((await add({ ...brand, autonomyMode: "automatic" })).code).toBe(1);
    expect((await add({ ...brand, styles: ["unknown"] })).code).toBe(1);
    expect((await add(brand)).code).toBe(0);
    expect((await run(["list"])).text).toContain("daily  Daily  hi  approve_all  active");
    expect(JSON.parse((await run(["show", "daily"])).text)).toMatchObject({ styles: brand.styles });
    expect(await readFile(join(root, "daily/niche.md"), "utf8")).toContain(profile.niche);
    await writeFile(file, JSON.stringify({ ...profile, tone: "Direct" }));
    expect((await run(["set", "daily"], { pause: true, profile: file })).code).toBe(0);
    expect(await getBrandBySlug(db, "daily")).toMatchObject({
      paused: true,
      profile: { tone: "Direct" },
    });
    await run(["set", "daily"], { resume: true });
    expect(await getBrandBySlug(db, "daily")).toMatchObject({
      paused: false,
      autonomyMode: "approve_all",
    });
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});
