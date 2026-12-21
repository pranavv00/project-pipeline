import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RenderInput } from "@studio/core";
import type { StillProps } from "./remotion/compositions";

/**
 * The Node-side API for the render driver and tests. Nothing here needs to
 * know how Remotion lays out a frame: bundle the entry point once, then pass
 * these props to selectComposition and renderMedia or renderStill.
 */

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Pass to bundle() as `entryPoint`. */
export const ENTRY_POINT = join(packageRoot, "src", "remotion", "index.ts");
/** Pass to bundle() as `publicDir`; it holds the bundled fonts. */
export const PUBLIC_DIR = join(packageRoot, "public");

export { COMPOSITION_IDS } from "./ids";
export * from "./remotion/icons";
export { loadTokens, TOKEN_NAMES } from "./tokens";
export { stylePreview, showcaseInput, sampleInput, sampleVoicedLine } from "./samples";
export { SAFE_AREA, safeRect } from "./layout/safe-area";
export { sceneFrames, videoFrames } from "./remotion/scene";
export { REEL_COMPOSITION_ID, type ReelProps } from "./reel";
export type { StillProps };

/** Input props for the Video composition. */
export function videoProps(input: RenderInput): RenderInput {
  return input;
}

/** Input props for the Still composition: one scene at a frame counted from the scene's start. */
export function stillProps(input: RenderInput, sceneId: string, frame: number): StillProps {
  if (!input.scenes.some((s) => s.id === sceneId))
    throw new Error(`no scene ${sceneId} in the render input`);
  return { input, sceneId, frame };
}

/**
 * Bundles the Remotion project once and returns the serve URL. Bundling is
 * slow; call it when the source changes, not per render:
 * https://www.remotion.dev/docs/bundle
 */
export async function bundleProject(
  options: { outDir?: string; onProgress?: (percent: number) => void } = {},
): Promise<string> {
  const { bundle } = await import("@remotion/bundler");
  return bundle({
    entryPoint: ENTRY_POINT,
    // Concurrent workers otherwise rename the same Webpack .pack_ file.
    enableCaching: false,
    publicDir: PUBLIC_DIR,
    rootDir: packageRoot,
    outDir: options.outDir,
    onProgress: options.onProgress,
  });
}
