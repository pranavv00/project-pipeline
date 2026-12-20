import { DesignTokens } from "@studio/core";
import demo from "../tokens/demo.json";
import sampleHindi from "../tokens/sample-hindi.json";

/** Every brand's token file, by the name a brand profile's `designTokens` uses. */
const TOKEN_FILES: Record<string, unknown> = {
  demo,
  "sample-hindi": sampleHindi,
};

export const TOKEN_NAMES = Object.keys(TOKEN_FILES);

export function loadTokens(name: string): DesignTokens {
  const file = TOKEN_FILES[name];
  if (file === undefined) {
    throw new Error(`no design tokens named "${name}". Known: ${TOKEN_NAMES.join(", ")}`);
  }
  return DesignTokens.parse(file);
}
