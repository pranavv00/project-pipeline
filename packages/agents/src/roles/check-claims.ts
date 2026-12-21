import { numbersIn, words } from "@studio/core";
import { z } from "zod";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRequest, AgentRunner } from "../runner/types";
import type { ChapterDraft } from "./write-chapter";

const Verdicts = z.strictObject({
  verdicts: z.array(
    z.strictObject({
      line: z.int().positive(),
      /** `no_fact` is only for a line that states nothing checkable. */
      verdict: z.enum(["supported", "unsupported", "no_fact"]),
      /** For a supported line, the deciding words of each claim's passage, in claim order. */
      evidence: z.array(z.string()),
      /** For an unsupported line, what is missing or stronger than its passages. */
      problem: z.string(),
    }),
  ),
});

const TASK = `Your task: judge every spoken line of a documentary against the passages its claims cite. Use the passages alone, never what you know.
supported: each claim is borne out by its own passage, and the line says nothing factual beyond its claims. That covers every name, number, date, cause and superlative, in the line and in the claim. Copy the deciding words of each claim's passage exactly into evidence, one entry per claim in order: at least three whole words, with every number the claim gives. Put … between parts copied from separate places.
unsupported: a claim or the line is missing from its passages or stronger than them, or the line states a fact and has no claims. Say what is wrong in problem.
no_fact: the line has no claims and states nothing that could be true or false, such as a turn of phrase or a pointer to what comes next.
Return one verdict per line, by number. Leave evidence empty and problem blank where they do not apply.`;

/** Whether words copied from a passage are enough to decide a claim: whole, in order, with its numbers. */
function decides(evidence: string, claim: { text: string; passage: string }): boolean {
  const passage = words(claim.passage);
  const least = Math.max(1, Math.min(3, passage.length));
  const copied = (part: string) => {
    const said = words(part);
    return said.length >= least && ` ${passage.join(" ")} `.includes(` ${said.join(" ")} `);
  };
  const given = new Set(numbersIn(evidence).map(Math.abs));
  return (
    (copied(evidence) || evidence.split(/…|\.{3}/).every(copied)) &&
    numbersIn(claim.text).every((n) => given.has(Math.abs(n)))
  );
}

/** The lines a chapter's own passages do not bear out, as sentences its writer can act on. */
export async function unsupportedClaims(
  runner: AgentRunner,
  { lines, sources }: Pick<ChapterDraft, "lines" | "sources">,
  scope: AgentRequest<unknown>["scope"],
): Promise<string[]> {
  const passages = new Map(
    sources.flatMap((s) => (s.passages ?? []).map((p) => [p.id, p.text] as const)),
  );
  const spoken = lines.map(({ text, claims }, i) => ({
    line: i + 1,
    text,
    claims: claims.map((c) => ({ text: c.text, passage: passages.get(c.passageId ?? "") ?? "" })),
  }));
  const { output } = await runner.run({
    role: "claim_checker",
    schema: Verdicts,
    system: systemPrompt(TASK),
    prompt: dataBlock("lines", JSON.stringify(spoken)),
    tools: "none",
    scope,
    fixtureKey: fixtureKeyFor(JSON.stringify(spoken)),
    check: ({ verdicts }) => {
      const seen = new Set(verdicts.map((v) => v.line));
      if (seen.size !== spoken.length || verdicts.length !== spoken.length)
        return `Return exactly one verdict for each of the ${spoken.length} lines.`;
      for (const { line, verdict, evidence } of verdicts) {
        const claims = spoken[line - 1]?.claims;
        if (!claims) return `There is no line ${line}.`;
        if (verdict === "supported" && !claims.length)
          return `Line ${line} has no claims, so it is no_fact or unsupported.`;
        if (verdict === "no_fact" && claims.length)
          return `Line ${line} has claims, so judge them as supported or unsupported.`;
        if (
          verdict === "supported" &&
          (evidence.length !== claims.length ||
            claims.some((claim, i) => !decides(evidence[i]!, claim)))
        )
          return `Copy the evidence for each claim of line ${line} word for word from its passage, at least three words and with every number in the claim. If the passage lacks a number, the line is unsupported.`;
      }
      return undefined;
    },
  });
  return output.verdicts
    .filter((v) => v.verdict === "unsupported")
    .map(({ line, problem }) => {
      const { id, text, claims } = lines[line - 1]!;
      const why = claims.length
        ? "which its passages do not support. Correct it or cite a passage that does."
        : "a fact with no claim. Cite a passage for it or cut it.";
      return `${id} says "${text}", ${why} ${problem}`.trim();
    });
}
