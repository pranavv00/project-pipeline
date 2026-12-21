import { lookup as resolve } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { SourceReader } from "./checks";

const MAX_BYTES = 3_000_000;
const MAX_TEXT = 200_000;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

// Every range that is not the public internet.
// https://www.iana.org/assignments/iana-ipv4-special-registry and iana-ipv6-special-registry
const reserved = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  reserved.addSubnet(net, bits, "ipv4");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  reserved.addSubnet(net, bits, "ipv6");

/** Whether an address is on the public internet, so a cited page can never point inside the network. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !reserved.check(address, "ipv4");
  return version === 6 && publicV6.check(address, "ipv6") && !reserved.check(address, "ipv6");
}

class Refused extends Error {}

/** Resolve once, refuse if any answer is private, and connect to exactly what was checked. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  resolve(hostname, { all: true }).then(
    (found) => {
      if (!found.length || found.some(({ address }) => !isPublicAddress(address)))
        return callback(new Refused("Not a public address"), "", 0);
      if (options.all) callback(null, found);
      else callback(null, found[0]!.address, found[0]!.family);
    },
    (error: NodeJS.ErrnoException) => callback(error, "", 0),
  );
};

/** Only plain web addresses on their usual ports, with no credentials in them. */
export function isReadableUrl(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return (
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.port === "" &&
    !url.username &&
    !url.password &&
    (isIP(host) === 0 || isPublicAddress(host))
  );
}

interface Page {
  type: string;
  body: Buffer;
}

function get(url: URL, signal: AbortSignal): Promise<Page | URL> {
  return new Promise((done, fail) => {
    const client = url.protocol === "https:" ? https : http;
    const request = client.get(
      url,
      {
        signal,
        lookup: publicLookup,
        headers: {
          accept: "text/html, text/plain;q=0.9",
          "accept-encoding": "gzip, deflate, br",
          "user-agent": "Mozilla/5.0 (compatible; source-checker)",
        },
      },
      (response) => {
        const { statusCode: status = 0, headers } = response;
        if (status >= 300 && status < 400 && headers.location) {
          response.destroy();
          return URL.canParse(headers.location, url.href)
            ? done(new URL(headers.location, url))
            : fail(new Refused("Unreadable redirect"));
        }
        const type = headers["content-type"]?.toLowerCase() ?? "";
        if (status !== 200 || !/^(text\/(html|plain)|application\/xhtml\+xml)/.test(type)) {
          response.destroy();
          return fail(new Refused(`Unreadable page: HTTP ${status} ${type}`));
        }
        const unpack = {
          gzip: createGunzip,
          deflate: createInflate,
          br: createBrotliDecompress,
        }[headers["content-encoding"] ?? ""];
        const body = unpack ? response.pipe(unpack()) : response;
        response.on("error", fail);
        const chunks: Buffer[] = [];
        let size = 0;
        body.on("error", fail);
        body.on("data", (chunk: Buffer) => {
          size += chunk.length;
          // Count unpacked bytes, so a small compressed page cannot fill memory.
          if (size > MAX_BYTES) {
            // Refuse first: a destroyed response reports nothing more.
            fail(new Refused("Page is too large"));
            response.destroy();
            body.destroy();
          } else chunks.push(chunk);
        });
        body.on("end", () => done({ type, body: Buffer.concat(chunks) }));
      },
    );
    request.on("error", fail);
  });
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  pound: "£",
  euro: "€",
  minus: "−",
  shy: "\u00ad",
  zwj: "\u200d",
  zwnj: "\u200c",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  deg: "°",
  times: "×",
  divide: "÷",
  plusmn: "±",
  frac12: "½",
  middot: "·",
  bull: "•",
  laquo: "«",
  raquo: "»",
  sbquo: "‚",
  bdquo: "„",
  prime: "′",
  yen: "¥",
  cent: "¢",
  sect: "§",
  copy: "©",
  reg: "®",
  trade: "™",
  szlig: "ß",
};
/** Named letters whose case matters and that no accent mark can build. */
const LETTERS: Record<string, string> = {
  oslash: "ø",
  Oslash: "Ø",
  aelig: "æ",
  AElig: "Æ",
  oelig: "œ",
  OElig: "Œ",
  eth: "ð",
  ETH: "Ð",
  thorn: "þ",
  THORN: "Þ",
};

const ACCENTS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  cedil: "\u0327",
  ring: "\u030a",
  caron: "\u030c",
};

/** Elements whose contents are never read, each with the tag that ends it. */
const HIDDEN = new Map(
  ["script", "style", "noscript", "template", "svg", "head"].map((name) => [
    name,
    new RegExp(`</${name}\\b`, "gi"),
  ]),
);
const BLOCK = /^(?:p|div|br|li|ul|ol|tr|h[1-6]|section|article|table|blockquote|pre)$/;

/**
 * A page's text with its tags taken out, read once from start to end. Each kind of missing
 * end is looked for only once, so a hostile page costs no more than its length.
 */
function withoutTags(html: string): string {
  const out: string[] = [];
  const unended = new Set<string>();
  const tag = /<(?:!--|[!?]|\/?([a-z][a-z0-9]*))/gi;
  let at = 0;
  for (let found = tag.exec(html); found; found = tag.exec(html)) {
    out.push(html.slice(at, found.index));
    if (found[0] === "<!--" && !unended.has("<!--")) {
      const end = html.indexOf("-->", tag.lastIndex);
      if (end >= 0) {
        out.push(" ");
        at = tag.lastIndex = end + 3;
        continue;
      }
      unended.add("<!--");
    }
    const end = html.indexOf(">", tag.lastIndex);
    if (end < 0) return out.join("");
    at = tag.lastIndex = end + 1;
    const name = found[1]?.toLowerCase() ?? "";
    const closing = html[found.index + 1] === "/";
    const last = HIDDEN.get(name);
    if (last && !closing && !unended.has(name)) {
      last.lastIndex = at;
      const close = last.exec(html);
      const past = close ? html.indexOf(">", last.lastIndex) : -1;
      if (past >= 0) {
        out.push(" ");
        at = tag.lastIndex = past + 1;
        continue;
      }
      unended.add(name);
    }
    if (BLOCK.test(name)) out.push("\n");
    else if (name === "td" || name === "th") out.push(" ");
  }
  out.push(html.slice(at));
  return out.join("");
}

/** The readable text of an HTML page, one line per block. */
export function pageText(html: string): string {
  return withoutTags(html)
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+\d*));/gi, (all, dec, hex, name) => {
      if (name) return LETTERS[name as string] ?? ENTITIES[(name as string).toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex as string, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(
      /&([a-z])(grave|acute|circ|tilde|uml|cedil|ring|caron);/gi,
      (_, letter: string, mark: string) => (letter + ACCENTS[mark.toLowerCase()]).normalize("NFC"),
    )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Read a cited page from the live web, or nothing when it cannot be read safely. */
export const livePages: SourceReader = async (address) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let url = new URL(address);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isReadableUrl(url)) return undefined;
      const page = await get(url, signal);
      if (page instanceof URL) {
        url = page;
        continue;
      }
      const charset = /charset=["']?([\w-]+)/.exec(page.type)?.[1] ?? "utf-8";
      const text = new TextDecoder(charset).decode(page.body);
      return (page.type.startsWith("text/plain") ? text : pageText(text)).slice(0, MAX_TEXT);
    }
  } catch {
    // An unreadable page is missing evidence, and the review holds on that.
  }
  return undefined;
};

/** The parts of a long page that bear on its claims, in page order. Short pages pass whole. */
export function relevantText(page: string, claims: readonly string[], max = 8000): string {
  if (page.length <= max) return page;
  const terms = new Set(
    claims.flatMap((c) => c.toLowerCase().match(/[\p{L}\p{M}]{4,}|\d[\d.,]*/gu) ?? []),
  );
  const blocks = page.split("\n").flatMap((line) => line.match(/[\s\S]{1,1200}/g) ?? []);
  const ranked = blocks
    .map((text, at) => ({
      at,
      text,
      hits: [...terms].filter((term) => text.toLowerCase().includes(term)).length,
    }))
    .sort((a, b) => b.hits - a.hits || a.at - b.at);
  const kept: typeof ranked = [];
  let size = 0;
  for (const block of ranked) {
    if (size + block.text.length + 1 > max) continue;
    kept.push(block);
    size += block.text.length + 1;
  }
  return kept
    .sort((a, b) => a.at - b.at)
    .map((b) => b.text)
    .join("\n");
}
