import process from "node:process";
import console from "node:console";
import { build } from "electron-builder";
import { cpSync, statSync, lstatSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve, relative } from "node:path";

// https://www.electron.build/ and https://www.electronjs.org/docs/latest/tutorial/code-signing
// https://www.electron.build/docs/features/code-signing/notarization (electron-builder uses @electron/notarize's notarytool).
// https://www.electron.build/docs/features/code-signing/code-signing-win (Azure Artifact Signing or WIN_CSC_LINK).
const env = process.env;
const apple = !!(env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER);
const azure = env.AZURE_SIGNING_ACCOUNT
  ? {
      endpoint: env.AZURE_SIGNING_ENDPOINT,
      certificateProfileName: env.AZURE_CERTIFICATE_PROFILE,
      codeSigningAccountName: env.AZURE_SIGNING_ACCOUNT,
      publisherName: env.AZURE_PUBLISHER_NAME,
    }
  : undefined;
const signed =
  process.platform === "darwin"
    ? apple
    : process.platform === "win32" && !!(azure || env.WIN_CSC_LINK || env.CSC_LINK);
if (!signed) {
  console.warn("Unsigned local build for " + process.platform + " " + process.arch);
  env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
}
const out = resolve(import.meta.dirname, "../out");
const files = await build({
  projectDir: import.meta.dirname,
  publish: "never",
  config: {
    electronDist: env.STUDIO_ELECTRON_DIST,
    appId: "studio.pipeline.desktop",
    productName: "Studio",
    forceCodeSigning: signed,
    directories: { output: join(out, "release") },
    artifactName: "${productName}-${version}-${os}-${arch}.${ext}",
    files: ["main.mjs", "core.cjs", "preload.cjs", "lifecycle.mjs"],
    npmRebuild: false,
    publish: [{ provider: "github", owner: "pranavv00", repo: "project-pipeline" }],
    mac: {
      target: apple ? ["dmg", "zip"] : ["zip"],
      identity: apple ? undefined : null,
      // What whisper-cli is built for. The other programs run on 13.0.
      minimumSystemVersion: "13.3",
      hardenedRuntime: true,
      notarize: apple,
      category: "public.app-category.video",
    },
    win: { target: "nsis", azureSignOptions: azure },
    nsis: { oneClick: true, perMachine: false },
    linux: { target: "AppImage", category: "AudioVideo" },
    // Keep executable dependencies and the pnpm symlinks intact outside asar.
    afterPack: ({ appOutDir }) => {
      const resources = join(
        appOutDir,
        process.platform === "darwin" ? "Studio.app/Contents/Resources" : "resources",
      );
      cpSync(join(out, "bin"), join(resources, "bin"), { recursive: true });
      const source = join(out, "runtime");
      const links = [];
      cpSync(source, join(resources, "runtime"), {
        recursive: true,
        verbatimSymlinks: true,
        filter(path) {
          // NSIS cannot preserve pnpm junctions. Save relative destinations only.
          if (process.platform !== "win32" || !lstatSync(path).isSymbolicLink()) return true;
          const target = relative(source, realpathSync(path));
          if (target.startsWith("..")) throw new Error("Unstaged junction " + path);
          links.push([relative(source, path), target]);
          return false;
        },
      });
      if (links.length) writeFileSync(join(resources, "junctions.json"), JSON.stringify(links));
    },
  },
});
for (const file of files) console.log(file, (statSync(file).size / 1048576).toFixed(1) + " MiB");
