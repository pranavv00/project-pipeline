import { normalizeText } from "@studio/core";
import { z } from "zod";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import type { ChapterDraft } from "./write-chapter";

const Verdicts = z.strictObject({
  verdicts: z.array(
    z.strictObject({
      claim: z.int().positive(),
      supported: z.boolean(),
      /** The words of the passage that settle it, copied exactly. Empty when nothing does. */
      evidence: z.string(),
    }),
  ),
});

const TASK = `Your task: judge whether each passage supports its claim. Use the passage alone, never what you know. Supported means a careful reader would accept the whole claim from the passage, including every name, number, date and cause in it. If any part is missing or stronger than the passage, it is not supported. Copy the deciding words exactly from the passage as evidence. Return one verdict per claim, by number.`;

const plain = (text: string) => normalizeText(text).replace(/\s+/g, " ").trim();

/** The claims a chapter's own passages do not bear out, as sentences its writer can act on. */
export async function unsupportedClaims(
  runner: AgentRunner,
  { lines, sources }: Pick<ChapterDraft, "lines" | "sources">,
  scope: AgentRequest<unknown>["scope"],
): Promise<string[]> {
  const passages = new Map(
    sources.flatMap((s) => (s.passages ?? []).map((p) => [p.id, p.text] as const)),
  );
  const claims = lines.flatMap((line) =>
    line.claims.map((claim) => ({
      line: line.id,
      text: claim.text,
      passage: passages.get(claim.passageId ?? "") ?? "",
    })),
  );
  if (!claims.length) return [];
  const { output } = await runner.run({
    role: "claim_checker",
    schema: Verdicts,
    system: systemPrompt(TASK),
    prompt: dataBlock(
      "claims",
      JSON.stringify(claims.map(({ text, passage }, i) => ({ claim: i + 1, text, passage }))),
    ),
    tools: "none",
    scope,
    fixtureKey: fixtureKeyFor(JSON.stringify(claims)),
    check: ({ verdicts }) => {
      const seen = new Set(verdicts.map((v) => v.claim));
      if (seen.size !== claims.length || verdicts.length !== claims.length)
        return `Return exactly one verdict for each of the ${claims.length} claims.`;
      for (const { claim, supported, evidence } of verdicts) {
        const passage = claims[claim - 1]?.passage;
        if (passage === undefined) return `There is no claim ${claim}.`;
        if (supported && !(plain(evidence) && plain(passage).includes(plain(evidence))))
          return `Copy the evidence for claim ${claim} word for word from its passage.`;
      }
      return undefined;
    },
  });
  return output.verdicts
    .filter((v) => !v.supported)
    .map(({ claim }) => {
      const { line, text } = claims[claim - 1]!;
      return `${line} claims "${text}", which its passage does not support. Correct it or cite a passage that does.`;
    });
}
