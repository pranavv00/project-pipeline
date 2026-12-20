import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
