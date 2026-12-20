/**
 * Renders one still per component, in both aspects, for the demo brand and the
 * Hindi sample brand, into out/stills. Usage:
 *   pnpm --filter @studio/render stills [outDir]
 */
import { join } from "node:path";
import { allStillJobs, renderStills } from "../src/stills";

const outDir = process.argv[2] ?? join(import.meta.dirname, "..", "out", "stills");
const files = await renderStills(allStillJobs(), outDir, (file) => console.log(file));
console.log(`${files.length} stills in ${outDir}`);
