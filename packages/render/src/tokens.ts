import { DesignTokens, type StyleSpec } from "@studio/core";
import minuteInCode from "../looks/minute-in-code.json";
import mythVsLedger from "../looks/myth-vs-ledger.json";
import oneChartProof from "../looks/one-chart-proof.json";
import paperTrail from "../looks/paper-trail.json";
import policyToWallet from "../looks/policy-to-wallet.json";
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

/**
 * Style looks: everything a style decides about how a video looks (palette,
 * type, motion, captions, grammar). The brand adds only its name and handle.
 * A style names its look in `StyleSpec.look`.
 */
const LOOK_FILES: Record<string, object> = {
  "one-chart-proof": oneChartProof,
  "policy-to-wallet": policyToWallet,
  "myth-vs-ledger": mythVsLedger,
  "minute-in-code": minuteInCode,
  "paper-trail": paperTrail,
};

export const LOOK_NAMES = Object.keys(LOOK_FILES);

/** A look worn by a brand: the look's tokens with the brand's name and handle. */
export function lookTokens(
  look: string,
  brand: Pick<DesignTokens, "name" | "handle">,
): DesignTokens {
  const file = LOOK_FILES[look];
  if (file === undefined) {
    throw new Error(`no style look named "${look}". Known: ${LOOK_NAMES.join(", ")}`);
  }
  return DesignTokens.parse({ ...file, name: brand.name, handle: brand.handle });
}

/**
 * The tokens a video in this style renders with: the style's look when it
 * names one, the brand's own tokens otherwise. Production should call this
 * where it now calls `loadTokens(brand.profile.designTokens)`.
 */
export function tokensForStyle(
  brandTokens: string | DesignTokens,
  spec: Pick<StyleSpec, "look">,
): DesignTokens {
  const brand = typeof brandTokens === "string" ? loadTokens(brandTokens) : brandTokens;
  return spec.look ? lookTokens(spec.look, brand) : brand;
}
