import process from "node:process";
import {
  copyFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import checksums from "./checksums.json" with { type: "json" };

const out = resolve(import.meta.dirname, "../out");
const bin = join(out, "bin");
const { platform, arch } = process;
const windows = platform === "win32";
const suffix = windows ? ".exe" : "";
const chrome = { darwin: "mac-" + arch, win32: "win64", linux: "linux64" }[platform];
const temporal =
  "temporal_cli_1.11.0_" +
  (windows ? "windows" : platform) +
  "_" +
  (arch === "x64" ? "amd64" : arch) +
  ".tar.gz";

function asset(base, name) {
  const file = join(out, name);
  if (!checksums[name]) throw new Error("Unsupported target " + name);
  if (!existsSync(file))
    execFileSync("curl", ["-fsSL", "--retry", "3", base + "/" + name, "-o", file]);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== checksums[name]) {
    rmSync(file);
    throw new Error("Checksum mismatch for " + name);
  }
  return file;
}

// Native builders only. https://googlechromelabs.github.io/chrome-for-testing/
// https://github.com/temporalio/cli/releases/tag/v1.11.0
// https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1
rmSync(bin, { force: true, recursive: true });
mkdirSync(bin, { recursive: true });
const archive = asset(
  "https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.112/" + chrome,
  "chrome-headless-shell-" + chrome + ".zip",
);
if (platform === "linux") execFileSync("unzip", ["-q", archive, "-d", bin]);
else execFileSync("tar", ["-xf", archive, "-C", bin]);
renameSync(join(bin, "chrome-headless-shell-" + chrome), join(bin, "chrome"));
execFileSync("tar", [
  "-xf",
  asset("https://github.com/temporalio/cli/releases/download/v1.11.0", temporal),
  "-C",
  bin,
  "temporal" + suffix,
]);
for (const file of ["ffmpeg", "ffprobe"]) {
  const path = asset(
    "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1",
    file + "-" + platform + "-" + arch,
  );
  const dest = join(bin, file + suffix);
  copyFileSync(path, dest);
  chmodSync(dest, 0o755);
}
