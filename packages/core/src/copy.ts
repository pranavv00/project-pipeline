import { hasControlCharacters, normalizeText } from "./text";

/**
 * Code checks on copy that gets published: titles, descriptions, captions and
 * tags. An agent answer or a source title can carry text that must never
 * reach a platform, whatever a reviewer thought of it.
 */

/**
 * YouTube counts the whole tag list against 500 characters, the separator
 * between tags included, and a tag with a space as if it were wrapped in
 * quotes. It drops, without an error, a tag over 100 characters or of one.
 * https://developers.google.com/youtube/v3/docs/videos#snippet.tags
 */
export const MAX_YOUTUBE_TAGS_LENGTH = 500;
export const MAX_YOUTUBE_TAG = 100;

export function youtubeTagsLength(tags: readonly string[]): number {
  const quoted = tags.reduce((sum, tag) => sum + tag.length + (/\s/.test(tag) ? 2 : 0), 0);
  return quoted + Math.max(0, tags.length - 1);
}

/** File and language suffixes that read like a domain but are not one, as in Node.js. */
const NOT_A_TLD = new Set(["js", "ts", "jsx", "tsx", "mjs", "cjs", "py"]);

/** The host a piece of text names, lowercased and without `www.`, for each bare domain in it. */
function domains(text: string): string[] {
  // Split on everything a host cannot hold, so the scan is one pass.
  return text.split(/[^\p{L}\p{N}.-]+/u).flatMap((token) => {
    const labels = token
      .replace(/^[.-]+|[.-]+$/g, "")
      .toLowerCase()
      .split(".");
    const tld = labels.at(-1) ?? "";
    if (labels.length < 2 || labels.some((l) => !l) || !/^\p{L}{2,63}$/u.test(tld)) return [];
    if (NOT_A_TLD.has(tld)) return [];
    return [labels.join(".").replace(/^www\./, "")];
  });
}

/** The web addresses `text` names, as `copyProblem` compares them. Said in the video, they may stand. */
export function namedHosts(text: string): string[] {
  return domains(normalizeText(text));
}

/** The host of a URL the way `copyProblem` compares it. */
export function copyHost(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.toLowerCase().replace(/^www\./, "") : "";
}

/**
 * Why `text` must not be published, or undefined. It refuses control and bidi
 * characters, angle brackets, @mentions, links with a scheme and bare domains
 * other than the hosts in `allowed`, such as the cited sources' own.
 */
export function copyProblem(text: string, allowed: readonly string[] = []): string | undefined {
  if (hasControlCharacters(text)) return "Remove control and text-direction characters.";
  // Compatibility forms and zero-width characters could disguise the rest.
  const plain = normalizeText(text);
  if (/[<>]/.test(plain)) return "Remove angle brackets.";
  if (/@[\p{L}\p{N}_]/u.test(plain)) return "Remove @mentions.";
  if (plain.includes("://")) return "Remove links.";
  const hosts = new Set(allowed.map((h) => h.toLowerCase().replace(/^www\./, "")));
  const foreign = domains(plain).find((host) => !hosts.has(host));
  if (foreign) return `Remove the web address ${foreign}.`;
  return undefined;
}
