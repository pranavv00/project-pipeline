import { PackageDraft, type Script, type VideoId } from "@studio/core";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRunner } from "../runner/types";

/** Request scored options. Code selects the winner and appends the full bibliography. */
export async function packageVideo(runner: AgentRunner, videoId: VideoId, script: Script) {
  const { language, workingTitle, lines } = script;
  const narration = lines.map((l) => l.text).join("\n");
  const { output } = await runner.run({
    role: "packager",
    tools: "none",
    scope: { videoId },
    schema: PackageDraft,
    fixtureKey: fixtureKeyFor(language + " " + workingTitle),
    system: systemPrompt(
      `Write native ${language} copy for this finished narration. Give ten distinct titles of at most 59 characters, scoring each 1–100 for clarity, specificity and appeal. No clickbait, unsupported promises, or invented numbers. Give a short summary, tags, hashtags with # and three distinct thumbnail headlines of at most four words each. Do not include URLs.`,
    ),
    prompt: dataBlock("narration", narration),
    check: (p) => {
      const copy = [...p.titles.map((t) => t.title), ...p.thumbnails, p.summary].join(" ");
      const numbers: string[] = narration.match(/\d+(?:[.,]\d+)*%?/g) ?? [];
      if ((copy.match(/\d+(?:[.,]\d+)*%?/g) ?? []).some((n) => !numbers.includes(n)))
        return "Use only numbers that appear in the video.";
      if (/https?:\/\/|you won't believe|shocking truth|click here/i.test(copy))
        return "Remove links and clickbait.";
      return undefined;
    },
  });
  return output;
}
