import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertSafeKey, DiskStore } from "../src/index";

let workDir: string;
beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "studio-storage-v2-"));
});
afterAll(() => rm(workDir, { recursive: true, force: true }));

describe("assertSafeKey and DiskStore", () => {
  it("rejects standard traversal, null bytes, overlong keys, and empty keys directly", () => {
    for (const key of [
      "",
      "/",
      "/etc/passwd",
      "../outside",
      "a/../b",
      "a/./b",
      "a//b",
      "a\\b",
      "a\0b",
      "a".repeat(513),
    ]) {
      expect(() => assertSafeKey(key), JSON.stringify(key)).toThrow(/unsafe object key/);
    }
    expect(() => assertSafeKey("a".repeat(512))).not.toThrow();
  });

  it("enforces assertSafeKey on every DiskStore method", async () => {
    const store = new DiskStore(join(workDir, "objects"));
    const bad = "a/../b";
    const tmp = join(workDir, "src.bin");
    await writeFile(tmp, "x");
    await expect(store.put(bad, Buffer.from("x"))).rejects.toThrow(/unsafe object key/);
    await expect(store.putFile(bad, tmp)).rejects.toThrow(/unsafe object key/);
    await expect(store.get(bad)).rejects.toThrow(/unsafe object key/);
    await expect(store.getToFile(bad, join(workDir, "dst.bin"))).rejects.toThrow(/unsafe object key/);
    await expect(store.head(bad)).rejects.toThrow(/unsafe object key/);
    await expect(store.signedUrl(bad)).rejects.toThrow(/unsafe object key/);
    await expect(store.delete(bad)).rejects.toThrow(/unsafe object key/);
  });

  it("BUG: assertSafeKey accepts Windows drive paths, percent-encoded traversal, and control chars", () => {
    // Expected: reject drive-letter prefixes, encoded path separators/dots, and CR/LF control chars.
    for (const key of [
      "C:secret.txt",
      "C:/Windows/win.ini",
      "%2e%2e/secret.txt",
      "..%2fsecret.txt",
      "a/%2e%2e/b",
      "a\nb.txt",
      "a\rb.txt",
    ]) {
      expect(() => assertSafeKey(key), JSON.stringify(key)).toThrow(/unsafe object key/);
    }
  });

  it("BUG: DiskStore follows symlinks pointing outside the store root", async () => {
    // Expected: DiskStore should resolve symlinks (realpath) or reject symlinked paths escaping root.
    const root = join(workDir, "sym-root");
    const outside = join(workDir, "outside-secret.txt");
    await writeFile(outside, "TOP_SECRET");
    const store = new DiskStore(root);
    await store.put("safe/placeholder.txt", Buffer.from("ok"));
    await symlink(outside, join(root, "safe", "escape.txt"));
    await expect(store.get("safe/escape.txt")).rejects.toThrow();
  });
});
