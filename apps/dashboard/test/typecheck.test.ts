import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("keeps deleted dev routes and Next's generated imports out of the typecheck inputs", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio-stale-types-"));
  const dashboard = resolve(import.meta.dirname, "..");
  const cwd = join(root, "apps/dashboard");
  try {
    await mkdir(join(cwd, ".next/dev/types"), { recursive: true });
    await mkdir(join(cwd, "src"));
    await writeFile(join(cwd, "src/page.tsx"), "export default function Page() {return null}");
    await writeFile(join(cwd, ".next/dev/types/validator.ts"), 'import "../../../src/deleted";');
    await writeFile(join(cwd, "next-env.d.ts"), 'import "./.next/dev/types/validator";');
    for (const file of ["../../tsconfig.base.json", "tsconfig.json", "tsconfig.check.json"])
      await copyFile(join(dashboard, file), join(cwd, file));
    const output = execFileSync(
      process.execPath,
      [
        resolve(dashboard, "../../node_modules/typescript/bin/tsc"),
        "--showConfig",
        "-p",
        "tsconfig.check.json",
      ],
      { cwd, encoding: "utf8" },
    );
    expect((JSON.parse(output) as { files: string[] }).files).toEqual(["./src/page.tsx"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
