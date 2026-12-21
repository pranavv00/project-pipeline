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
          return done(new URL(headers.location, url));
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
            response.destroy();
            body.destroy(new Refused("Page is too large"));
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
};

const ACCENTS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  cedil: "\u0327",
};

/** The readable text of an HTML page, one line per block. */
export function pageText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(
      /<\/?(?:p|div|br|li|ul|ol|tr|h[1-6]|section|article|table|blockquote|pre)\b[^>]*>/gi,
      "\n",
    )
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
      if (name) return ENTITIES[(name as string).toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex as string, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/&([a-z])(grave|acute|circ|tilde|uml|cedil);/gi, (_, letter: string, mark: string) =>
      (letter + ACCENTS[mark.toLowerCase()]).normalize("NFC"),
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
