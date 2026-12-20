import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ObjectStore } from "@studio/storage";

// https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
/** Hash the actual bytes with bounded memory, independently of the storage key. */
export async function fileDigest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    if (!Buffer.isBuffer(chunk)) throw new Error("Expected binary media");
    hash.update(chunk);
  }
  return hash.digest("hex");
}

/** Read the media before acquiring the shared scheduling lock. */
export async function storedDigest(store: ObjectStore, key: string) {
  const dir = await mkdtemp(join(tmpdir(), "studio-digest-"));
  try {
    const path = join(dir, "render");
    await store.getToFile(key, path);
    return await fileDigest(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
