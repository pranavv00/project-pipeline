import process from "node:process";
import console from "node:console";
import { basename, dirname, join, relative, resolve } from "node:path";
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../../..");
const dashboard = join(root, "apps/dashboard");
const runtime = resolve(import.meta.dirname, "../out/runtime");
const copy = (from, to) =>
  cpSync(from, to, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (path) => !/^\.env($|\.)|^\.studio$/.test(basename(path)),
  });
const target = (path) => join(runtime, relative(root, path));
const visited = new Set();

// Follow only production links, retaining pnpm's relative layout and the Remotion patch.
function dependency(link) {
  if (!existsSync(link)) return;
  // Desktop uses the creator’s own signed-in CLI. Do not redistribute the SDK’s optional CLI.
  if (basename(link).startsWith("claude-agent-sdk-")) return;
  const folder = realpathSync(link);
  const dest = target(link);
  if (relative(root, folder).startsWith(".."))
    throw new Error("Dependency outside workspace: " + folder);
  if (!existsSync(dest)) {
    mkdirSync(dirname(dest), { recursive: true });
    if (process.platform === "win32") symlinkSync(target(folder), dest, "junction");
    else symlinkSync(relative(dirname(dest), target(folder)), dest, "dir");
  }
  if (visited.has(folder)) return;
  visited.add(folder);
  const manifest = join(folder, "package.json");
  const workspace = !folder.includes("node_modules");
  if (workspace) {
    if (!existsSync(manifest)) return;
    for (const name of [
      "src",
      "public",
      "tokens",
      "looks",
      "fixtures",
      "migrations",
      "package.json",
      // Part of the fingerprint that tells one drawn scene from another.
      "remotion-renderer.patch",
    ]) {
      const path = join(folder, name);
      if (existsSync(path)) copy(path, target(path));
    }
  } else copy(folder, target(folder));
  const pkg = JSON.parse(readFileSync(manifest));
  const modules = workspace
    ? join(folder, "node_modules")
    : resolve(folder, pkg.name.startsWith("@") ? "../.." : "..");
  for (const name of Object.keys({
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
    ...pkg.peerDependencies,
  })) {
    dependency(join(modules, name));
  }
}

rmSync(runtime, { force: true, recursive: true });
copy(join(dashboard, ".next/standalone"), runtime);
copy(join(dashboard, ".next/static"), target(join(dashboard, ".next/static")));
if (existsSync(join(dashboard, "public")))
  copy(join(dashboard, "public"), target(join(dashboard, "public")));
dependency(join(root, "apps/cli/node_modules/@studio/workflows"));
dependency(join(root, "node_modules/tsx"));
const triple = {
  darwin: process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin",
  win32: "x86_64-pc-windows-msvc",
  linux: "x86_64-unknown-linux-gnu",
}[process.platform];
// Both packages carry their native code for every system.
for (const [builds, ours] of [
  ["@temporalio+core-bridge*/node_modules/@temporalio/core-bridge/releases/*", triple],
  [
    "onnxruntime-node*/node_modules/onnxruntime-node/bin/napi-v3/*/*",
    join(process.platform, process.arch),
  ],
])
  for (const build of globSync("node_modules/.pnpm/" + builds, { cwd: runtime }))
    if (!build.endsWith(ours)) rmSync(join(runtime, build), { recursive: true });
copy(join(root, "tsconfig.base.json"), join(runtime, "tsconfig.base.json"));
copy(
  join(import.meta.dirname, "../src/runtime.mjs"),
  join(runtime, "packages/workflows/desktop.mjs"),
);
copy(join(import.meta.dirname, "../src/register.mjs"), join(runtime, "register.mjs"));
copy(join(root, "brain/controller"), join(runtime, "brain/controller"));
copy(join(root, "brain/demo"), join(runtime, "brain/demo"));

// Only rewrite staged copies. The installed app is read-only and worker forks resolve
// --import relative to the writable data directory, where there is no node_modules.
function relocate(file, original, replacement) {
  const path = join(runtime, "packages", file);
  const source = readFileSync(path, "utf8");
  if (!source.includes(original)) throw new Error("Desktop path changed in " + file);
  writeFileSync(path, source.replace(original, replacement));
}
relocate(
  "agents/src/brain/brain.ts",
  'fileURLToPath(new URL("../../../../brain", import.meta.url))',
  "process.env.STUDIO_BRAIN_DIR",
);
if (existsSync(join(runtime, "packages/agents/src/providers/settings.ts"))) {
  relocate(
    "agents/src/providers/settings.ts",
    "import { fileURLToPath }",
    "import { fileURLToPath, pathToFileURL }",
  );
  relocate(
    "agents/src/providers/settings.ts",
    'new URL("../../../../.studio/providers.json", import.meta.url)',
    "pathToFileURL(process.env.STUDIO_PROVIDERS_FILE)",
  );
}
for (const file of [
  "render/src/driver/renderer.ts",
  "render/src/driver/reel.ts",
  "media/src/podcast/listen.ts",
])
  relocate(file, '["--import", "tsx"', '["--import", import.meta.resolve("tsx")');

// next.config.mjs externalizes these modules by absolute filename on the build host.
const driver = createRequire(join(root, "packages/db/package.json"));
for (const file of globSync("**/*.js", { cwd: join(runtime, "apps/dashboard/.next/server") })) {
  const path = join(runtime, "apps/dashboard/.next/server", file);
  const source = readFileSync(path, "utf8");
  let result = source;
  for (const name of ["pg", "@electric-sql/pglite", "@electric-sql/pglite-pgvector"]) {
    const absolute = driver.resolve(name);
    result = result.replaceAll(
      JSON.stringify(absolute),
      JSON.stringify("./" + relative(dirname(path), target(absolute)).replaceAll("\\", "/")),
    );
  }
  if (result !== source) writeFileSync(path, result);
}
// Check imports in the staged tree before spending time signing or compressing it.
process.env.STUDIO_PROVIDERS_FILE = join(runtime, "providers.json");
process.env.STUDIO_BRAIN_DIR = join(runtime, "brain");
await import(pathToFileURL(join(runtime, "register.mjs")));
await import(pathToFileURL(join(runtime, "packages/workflows/desktop.mjs")));
// A render reads these files by name, so no import would miss one.
const { pictureHash } = await import(
  pathToFileURL(join(runtime, "packages/render/src/driver/checkpoint.ts"))
);
await pictureHash();
console.log("Staged standalone dashboard and", visited.size, "runtime dependencies");
