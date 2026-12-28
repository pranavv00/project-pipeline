import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DiskStore, S3Store, assertSafeKey, type ObjectStore } from "../src/index";

let workDir: string;
beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "studio-storage-"));
});
afterAll(() => rm(workDir, { recursive: true, force: true }));

/** The behaviour every store must share. Run against each store below. */
function storeContract(name: string, makeStore: () => ObjectStore) {
  describe(name, () => {
    const prefix = `test/${randomUUID()}`;
    let store: ObjectStore;
    beforeAll(() => {
      store = makeStore();
    });

    it("stores bytes and reads them back", async () => {
      const key = `${prefix}/voice/line-1.wav`;
      await store.put(key, Buffer.from("not really audio"), { contentType: "audio/wav" });
      expect((await store.get(key)).toString()).toBe("not really audio");
      expect((await store.get(key, { start: 4, end: 9 })).toString()).toBe("really");
      expect(await store.head(key)).toMatchObject({ sizeBytes: 16 });
    });

    it("moves files in and out without loading them whole", async () => {
      const source = join(workDir, `${randomUUID()}.bin`);
      const target = join(workDir, "nested", `${randomUUID()}.bin`);
      const bytes = Buffer.alloc(300_000, 7);
      await writeFile(source, bytes);

      const key = `${prefix}/renders/9x16.mp4`;
      await store.putFile(key, source, { contentType: "video/mp4" });
      await store.getToFile(key, target);
      expect((await readFile(target)).equals(bytes)).toBe(true);
    });

    it("overwrites an object stored under the same key", async () => {
      const key = `${prefix}/thumb.png`;
      await store.put(key, Buffer.from("first"));
      await store.put(key, Buffer.from("second"));
      expect((await store.get(key)).toString()).toBe("second");
    });

    it("reports a missing object as undefined, and deleting it is not an error", async () => {
      const key = `${prefix}/missing.txt`;
      expect(await store.head(key)).toBeUndefined();
      await store.delete(key);
      await store.put(key, Buffer.from("x"));
      await store.delete(key);
      expect(await store.head(key)).toBeUndefined();
    });

    it("hands out a link to the object", async () => {
      const key = `${prefix}/signed.txt`;
      await store.put(key, Buffer.from("signed content"));
      const url = await store.signedUrl(key, 60);
      expect(url).toMatch(/^(file|https?):\/\//);
      if (url.startsWith("http")) {
        // A real signed link must work with no credentials at all.
        const response = await fetch(url);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("signed content");
      }
    });

    it("refuses keys that could escape the store", async () => {
      for (const key of [
        "../outside.txt",
        "/etc/passwd",
        "a/../../b",
        "a//b",
        "",
        "a\\b",
        "a/./b",
      ]) {
        await expect(store.put(key, Buffer.from("x"))).rejects.toThrow(/unsafe object key/);
        await expect(store.get(key)).rejects.toThrow(/unsafe object key/);
      }
    });
  });
}

storeContract("DiskStore", () => new DiskStore(join(workDir, "objects")));

// Runs with `pnpm test:stack`, against the MinIO from docker-compose.
const s3Endpoint = process.env.STUDIO_TEST_S3_ENDPOINT;
if (s3Endpoint) {
  storeContract(
    "S3Store (MinIO)",
    () =>
      new S3Store({
        endpoint: s3Endpoint,
        region: "us-east-1",
        bucket: "studio-test",
        accessKeyId: "studio",
        secretAccessKey: "studio-local-secret",
      }),
  );
}

describe("assertSafeKey", () => {
  it("accepts the keys we actually use", () => {
    for (const key of [
      "videos/7f3c/voice/v1/track.wav",
      "videos/7f3c/render/v2/9x16.mp4",
      "styles/news-in-24-hours/preview.png",
    ]) {
      expect(() => assertSafeKey(key)).not.toThrow();
    }
  });
});

it.each([
  "/absolute",
  "..",
  "ok\0bad",
  "k".repeat(513),
  "nested/D:drive",
  "%252e%252e/a",
  "a%5Cb",
  "a\tb",
  "a\u007fb",
])("rejects unsafe key %# before any filesystem or SDK call", (key) =>
  expect(() => assertSafeKey(key)).toThrow(/unsafe object key/),
);

it.each(["leaf", "directory", "root"])(
  "blocks a symlink at the %s on every disk operation",
  async (where) => {
    const root = join(workDir, where);
    const store = new DiskStore(root);
    const outside = join(workDir, where + ".txt");
    await writeFile(outside, "untouched");
    if (where !== "root") await store.put("safe", Buffer.from("ok"));
    const link = where === "root" ? root : join(root, "link");
    await symlink(where === "leaf" ? outside : workDir, link);
    const prefix = where === "root" ? "" : "link/";
    const key = where === "leaf" ? "link" : prefix + where + ".txt";
    await expect(store.put(key, Buffer.from("bad"))).rejects.toThrow(/symbolic link/);
    await expect(store.putFile(key, outside)).rejects.toThrow(/symbolic link/);
    await expect(store.get(key)).rejects.toThrow(/symbolic link/);
    await expect(store.getToFile(key, join(workDir, "copy"))).rejects.toThrow(/symbolic link/);
    await expect(store.head(key)).rejects.toThrow(/symbolic link/);
    await expect(store.signedUrl(key)).rejects.toThrow(/symbolic link/);
    await expect(store.delete(key)).rejects.toThrow(/symbolic link/);
    if (where !== "leaf") {
      await expect(store.put(prefix + "nested-escape/new", Buffer.from("bad"))).rejects.toThrow();
      await expect(readFile(join(workDir, "nested-escape"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
    expect(await readFile(outside, "utf8")).toBe("untouched");
  },
);

it("does not create the target of a dangling object link", async () => {
  const root = join(workDir, "dangling");
  const store = new DiskStore(root);
  const outside = join(workDir, "absent");
  await store.put("safe", Buffer.from("ok"));
  await symlink(outside, join(root, "link"));
  await expect(store.put("link", Buffer.from("bad"))).rejects.toThrow(/symbolic link/);
  await expect(readFile(outside)).rejects.toMatchObject({ code: "ENOENT" });
});
