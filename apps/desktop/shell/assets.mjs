import process from "node:process";
import console from "node:console";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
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

/** Fetch a file once and check it. `remote` is its name at `base`, when that says too little here. */
function asset(base, name, remote = name) {
  const file = join(out, name);
  if (!checksums[name]) throw new Error("Unsupported target " + name);
  if (!existsSync(file))
    execFileSync("curl", ["-fsSL", "--retry", "3", base + "/" + remote, "-o", file]);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== checksums[name]) {
    rmSync(file);
    throw new Error("Checksum mismatch for " + name);
  }
  return file;
}

// Native builders only. https://googlechromelabs.github.io/chrome-for-testing/
// https://github.com/temporalio/cli/releases/tag/v1.11.0
// https://ffmpeg.martin-riedl.de/, https://github.com/BtbN/FFmpeg-Builds and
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
// The editors need FFmpeg 8 or later, and a build with nonfree parts may not be given to others.
if (platform === "linux") {
  const name = "ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-9.1";
  const builds =
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45";
  const programs = ["ffmpeg", "ffprobe"].map((file) => name + "/bin/" + file);
  const path = asset(builds, name + ".tar.xz");
  execFileSync("tar", ["-xf", path, "-C", bin, "--strip-components", "2", ...programs]);
} else
  for (const file of ["ffmpeg", "ffprobe"]) {
    if (windows) {
      const builds = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1";
      copyFileSync(asset(builds, file + "-win32-x64"), join(bin, file + suffix));
      continue;
    }
    const build = { arm64: "arm64/1795207104_9.1", x64: "amd64/1795212433_9.1" }[arch];
    const path = asset(
      "https://ffmpeg.martin-riedl.de/download/macos/" + build,
      file + "-9.1-darwin-" + arch + ".zip",
      file + ".zip",
    );
    execFileSync("tar", ["-xf", path, "-C", bin]);
  }

// The editors do not run on Windows. whisper.cpp releases no program for macOS or Linux.
if (!windows) buildWhisper();

// https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/build-xcframework.sh has the portable flags
// and the macOS version. https://github.com/Kitware/CMake/releases/tag/v4.5.2
/** Build whisper-cli as one file that needs nothing outside the system. */
function buildWhisper() {
  const unpack = (archive, folder, depth) => {
    const to = join(out, folder);
    mkdirSync(to, { recursive: true });
    execFileSync("tar", ["-xzf", archive, "-C", to, "--strip-components", String(depth)]);
    return to;
  };
  // Taken out of CMake.app, because macOS does not let a second build write into an app.
  const [target, depth] = platform === "darwin" ? ["macos-universal", 3] : ["linux-x86_64", 1];
  const cmake = unpack(
    asset(
      "https://github.com/Kitware/CMake/releases/download/v4.5.2",
      "cmake-4.5.2-" + target + ".tar.gz",
    ),
    "cmake",
    depth,
  );
  const source = unpack(
    asset(
      "https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.9.6",
      "whisper.cpp-1.9.6.tar.gz",
    ),
    "whisper",
    1,
  );
  const build = join(out, "whisper-build");
  const run = (args) =>
    execFileSync(join(cmake, "bin/cmake"), args, { stdio: ["ignore", "ignore", "inherit"] });
  run([
    ...["-S", source, "-B", build, "-DCMAKE_BUILD_TYPE=Release", "-DBUILD_SHARED_LIBS=OFF"],
    // Not this computer's own instructions, which an older one may lack.
    ...["-DGGML_NATIVE=OFF", "-DGGML_OPENMP=OFF", "-DGGML_METAL_EMBED_LIBRARY=ON"],
    ...["-DCMAKE_OSX_DEPLOYMENT_TARGET=13.3", "-DWHISPER_BUILD_TESTS=OFF"],
  ]);
  run(["--build", build, "--target", "whisper-cli", "-j", String(availableParallelism())]);
  copyFileSync(join(build, "bin/whisper-cli"), join(bin, "whisper-cli"));
  copyFileSync(join(source, "LICENSE"), join(bin, "whisper-cli.LICENSE"));
  const linked = platform === "darwin" ? ["otool", "-L"] : ["ldd"];
  const libraries = execFileSync(linked[0], [...linked.slice(1), join(bin, "whisper-cli")]);
  console.log(String(libraries));
  if (platform === "darwin" && /^\t(?!\/usr\/lib\/|\/System\/)/m.test(libraries))
    throw new Error("whisper-cli needs a library that macOS does not have");
}
