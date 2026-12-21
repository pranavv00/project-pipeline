import process from "node:process";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
const home = homedir();
const base =
  process.platform === "darwin"
    ? join(home, "Library/Application Support")
    : process.platform === "win32"
      ? process.env.APPDATA
      : process.env.XDG_CONFIG_HOME || join(home, ".config");
const dir = process.env.STUDIO_USER_DATA || join(base, "Studio");
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  USER: process.env.USER,
  USERPROFILE: process.env.USERPROFILE,
  APPDATA: process.env.APPDATA,
  SystemRoot: process.env.SystemRoot,
  STUDIO_EMBEDDED_DIR: join(dir, "pglite"),
  STUDIO_OBJECT_DIR: join(dir, "objects"),
  STUDIO_PROVIDERS_FILE: join(dir, "providers.json"),
  PUBLISH_MODE: "dry_run",
};
delete env.DATABASE_URL;
try {
  const { pid, port, address } = JSON.parse(await readFile(join(dir, "running.json"), "utf8"));
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code !== "EPERM") throw error;
  }
  env.DATABASE_URL = "postgres://postgres@127.0.0.1:" + port + "/postgres";
  env.TEMPORAL_ADDRESS = address;
} catch (error) {
  if (!["ENOENT", "ESRCH"].includes(error.code)) throw error;
}
const cli = spawn(
  process.execPath,
  ["--import", "tsx", "apps/cli/src/main.ts", ...process.argv.slice(2)],
  { env, stdio: "inherit" },
);
cli.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
