import {
  copyHost,
  copyProblem,
  isOwnLabel,
  namedHosts,
  normalizeText,
  PackageDraft,
  type Script,
  type VideoId,
} from "@studio/core";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import type { AgentRunner } from "../runner/types";

const NUMBER = /\d+(?:[.,]\d+)*%?/g;
// Words too common to be a useful tag.
const FILLER = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "what",
  "your",
  "you",
]);
const CLICKBAIT =
  /https?:\/\/|you[\s_]*won['’]?t[\s_]*believe|shocking[\s_]*truth|click[\s_]*here/i;

/** The numbers written in a text, in ASCII digits whichever script wrote them. */
const figures = (text: string): string[] =>
  text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).match(NUMBER) ?? [];

/** What the packager produced, and whether it came from the deterministic fallback rather than an agent. */
export interface PackagerResult {
  draft: PackageDraft;
  /** True when no agent or recording answered and the package was assembled from the script. */
  fallback: boolean;
}

/** What the packager reads: a script, or a filmed video's transcript in its place. */
export type Narration = Pick<Script, "language" | "workingTitle" | "styleSlug"> & {
  lines: readonly { text: string }[];
  sources: readonly { title: string; url?: string }[];
};

/**
 * Hosts published copy may name: the cited sources' own, those said in the video, such as a product
 * called ASP.NET, and the brand's if its name is one.
 */
function ownHosts(script: Narration, brandName?: string): string[] {
  return [
    ...script.sources.flatMap((s) => (s.url ? [copyHost(s.url)] : [])),
    ...namedHosts([...script.lines.map((l) => l.text), brandName ?? ""].join("\n")),
  ];
}

/** Request scored options. Code selects the winner and appends the full bibliography. */
export async function packageVideo(
  runner: AgentRunner,
  videoId: VideoId,
  script: Narration,
  brandName?: string,
) {
  return (await draftPackage(runner, videoId, script, brandName)).draft;
}

/**
 * Like `packageVideo`, but also says whether the draft is the offline fallback.
 * `review` is why the last package of this same video was sent back.
 */
export async function draftPackage(
  runner: AgentRunner,
  videoId: VideoId,
  script: Narration,
  brandName?: string,
  review?: string,
): Promise<PackagerResult> {
  const { language, workingTitle, lines } = script;
  const narration = lines.map((l) => l.text).join("\n");
  // The live runner never calls `offline`, so this flag is only ever set offline.
  let fallback = false;
  const { output } = await runner.run({
    role: "packager",
    tools: "none",
    scope: { videoId },
    schema: PackageDraft,
    fixtureKey: fixtureKeyFor(language + " " + workingTitle),
    system: systemPrompt(
      `Write native ${language} copy for this finished narration. Give ten distinct titles of at most 59 characters, scoring each 1–100 for clarity, specificity and appeal. No clickbait, unsupported promises, or invented numbers. Give a short summary, tags, hashtags with # and three distinct thumbnail headlines of at most four words each. Do not include URLs. Review feedback, when given, says why the last package was sent back. Fix every problem it lists.`,
    ),
    prompt: [
      dataBlock("narration", narration),
      ...(review ? [dataBlock("review feedback", review)] : []),
    ].join("\n\n"),
    offline: () => {
      fallback = true;
      return offlinePackage(script);
    },
    check: (p) => {
      // A channel's own name may hold a number ("Tech in 24"). As a tag it is a label, not a claim.
      const labels = [...p.tags, ...p.hashtags].filter((label) => !isOwnLabel(label, brandName));
      const copy = [...p.titles.map((t) => t.title), ...p.thumbnails, p.summary, ...labels].join(
        " ",
      );
      const numbers = figures(narration);
      if (figures(copy).some((n) => !numbers.includes(n)))
        return "Use only numbers that appear in the video.";
      if (CLICKBAIT.test(copy)) return "Remove links and clickbait.";
      const hosts = ownHosts(script, brandName);
      return [...p.titles.map((t) => t.title), p.summary, ...p.tags, ...p.thumbnails]
        .map((text) => copyProblem(text, hosts))
        .find(Boolean);
    },
  });
  return { draft: output, fallback };
}

/** Cut text at a word boundary so it fits `max` characters. */
function clip(text: string, max: number): string {
  const clean = normalizeText(text).trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : clean.slice(0, max)).replace(/[\s,;:—–-]+$/u, "");
}

/** Keep the first occurrence of each text, compared without case or spacing differences. */
function distinct(texts: string[]): string[] {
  const seen = new Set<string>();
  return texts.filter((t) => {
    const key = normalizeText(t).toLowerCase();
    if (!t || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A plain, valid package assembled from the script alone, for offline runs
 * with no recording. Titles come from the working title and the narration,
 * the summary from the opening lines; the workflow appends the sources to
 * the description. It invents nothing: every number in it is in the narration.
 */
export function offlinePackage(script: Narration): PackageDraft {
  const narration = script.lines.map((l) => l.text);
  const spoken = new Set(figures(narration.join("\n")));
  const hosts = ownHosts(script);
  const usable = (text: string) =>
    !CLICKBAIT.test(text) && !copyProblem(text, hosts) && figures(text).every((n) => spoken.has(n));
  const [lead = script.workingTitle] = script.workingTitle.split(/\s+[—–|:]\s+/u);
  const base = [lead, script.workingTitle, ...narration].find(usable) ?? narration[0]!;

  const titleOptions = distinct(
    [script.workingTitle, lead, ...script.sources.map((s) => s.title), ...narration]
      .filter(usable)
      .map((t) => clip(t, 59)),
  );
  const letters = "ABCDEFGHIJ";
  for (let i = 0; titleOptions.length < 10; i++)
    titleOptions.push(`${clip(base, 55)} (${letters[i]})`);
  const titles = titleOptions.slice(0, 10).map((title, i) => ({ title, score: 60 - i * 5 }));

  const summary = narration.filter(usable).slice(0, 3).join(" ").trim() || clip(base, 59);

  const terms = distinct(
    normalizeText(base)
      .split(/\s+/u)
      .map((w) => w.replace(/['’]s$/u, "").replace(/[^\p{L}\p{M}\p{N}]/gu, ""))
      .filter((w) => w.length >= 3 && !FILLER.has(w.toLowerCase())),
  );
  const tags = terms.length ? terms.slice(0, 8).map((t) => t.toLowerCase()) : [script.styleSlug];
  const hashtags = (
    terms.length ? terms.slice(0, 4) : [script.styleSlug.replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")]
  ).map((t) => "#" + t);

  const fourWords = (text: string) =>
    clip(normalizeText(text).split(/\s+/u).slice(0, 4).join(" "), 48).replace(/[?.!,;:]+$/u, "");
  const covers = distinct(
    [lead, ...script.sources.map((s) => s.title), ...narration].filter(usable).map(fourWords),
  );
  const short = fourWords(base).split(" ").slice(0, 3).join(" ");
  for (let i = 0; covers.length < 3; i++) covers.push(`${short} ${letters[i]}`.trim());

  return PackageDraft.parse({ titles, summary, tags, hashtags, thumbnails: covers.slice(0, 3) });
}
