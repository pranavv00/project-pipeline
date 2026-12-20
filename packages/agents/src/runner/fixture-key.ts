import { createHash } from "node:crypto";

const SAFE = /^[A-Za-z0-9._-]{1,120}$/;

/**
 * A file-name-safe recording key for a source item id. Ids that are already
 * safe (video ids, post ids) are used as they are, so a recording's name is
 * the id. Others, such as feed guids that are URLs, get a readable stem and a
 * short hash so two ids never share a file.
 */
export function fixtureKeyFor(id: string): string {
  if (SAFE.test(id) && !id.startsWith(".")) return id;
  const stem = id
    .replace(/^https?:\/\//, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._]+/, "")
    .slice(0, 60);
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 10);
  return `${stem}-${hash}`;
}

export function isSafeFixtureKey(key: string): boolean {
  return SAFE.test(key) && !key.startsWith(".");
}
