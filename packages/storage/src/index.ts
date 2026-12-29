import { constants, createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, open, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Config } from "@studio/core";

/**
 * Where media lives: voice audio, renders, thumbnails.
 *
 * Two stores implement this. S3 (MinIO locally) is the real one. The disk
 * store keeps files under `.studio/objects` so the pipeline runs with no
 * Docker. Rows in `artifacts` hold the key, never a path or URL.
 */
export interface ObjectStore {
  readonly kind: "s3" | "disk";
  /** Verify the bucket before starting a batch of writes. */
  check?(): Promise<void>;
  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void>;
  /** Streams a file up, so a large render never sits in memory. */
  putFile(key: string, filePath: string, options?: PutOptions): Promise<void>;
  /** The whole object, or only the bytes from `start` to `end`, both included. */
  get(key: string, range?: { start: number; end: number }): Promise<Buffer>;
  getToFile(key: string, filePath: string): Promise<void>;
  /** Undefined when there is no such object. */
  head(key: string): Promise<{ sizeBytes: number; contentType?: string } | undefined>;
  /**
   * A link that works for a limited time. Instagram fetches the video from
   * this URL at publish time, so it must be reachable from the internet in
   * live mode. The disk store returns a file:// URL, which only fakes accept.
   */
  signedUrl(key: string, expiresInSec: number): Promise<string>;
  delete(key: string): Promise<void>;
}

export interface PutOptions {
  contentType?: string;
}

/** Keys are slash-separated names under our control. This rejects anything that could escape the store. */
export function assertSafeKey(key: string): void {
  const safe =
    key.length > 0 &&
    key.length <= 512 &&
    !key.includes("\\") &&
    !/\p{Cc}/u.test(key) &&
    // Keys are raw names. Reject encoded path syntax, including nested escapes.
    !/%(?:25|2e|2f|5c|3a|[01][a-f\d]|7f|[89][a-f\d])/i.test(key) &&
    !/(?:^|\/)[a-z]:/i.test(key) &&
    key.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
  if (!safe) throw new Error(`unsafe object key: ${JSON.stringify(key)}`);
}

// lstat also exposes dangling links, which would otherwise create an outside file on write.
async function rejectLink(path: string) {
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error("unsafe object key: symbolic link");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

export class DiskStore implements ObjectStore {
  readonly kind = "disk";
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private async path(key: string, createParents = false): Promise<string> {
    assertSafeKey(key);
    let path = this.root;
    // Only the configured parent of the store is trusted. Recursive mkdir
    // below the root could create directories through an unchecked link.
    if (createParents) await mkdir(dirname(path), { recursive: true });
    for (const part of key.split("/")) {
      if (createParents) {
        try {
          await mkdir(path);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        }
      }
      await rejectLink(path);
      path = join(path, part);
    }
    await rejectLink(path);
    return path;
  }

  private async openObject(key: string, write = false) {
    const path = await this.path(key, write);
    const flags = write
      ? constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC
      : constants.O_RDONLY;
    // Enforce the leaf check again atomically when opening the file.
    return open(path, flags | constants.O_NOFOLLOW);
  }

  async put(key: string, body: Uint8Array): Promise<void> {
    const file = await this.openObject(key, true);
    try {
      await file.writeFile(body);
    } finally {
      await file.close();
    }
  }

  async putFile(key: string, filePath: string): Promise<void> {
    assertSafeKey(key);
    const source = await open(filePath, constants.O_RDONLY);
    try {
      const target = await this.openObject(key, true);
      await pipeline(source.createReadStream(), target.createWriteStream());
    } finally {
      await source.close();
    }
  }

  async get(key: string, range?: { start: number; end: number }): Promise<Buffer> {
    const file = await this.openObject(key);
    try {
      if (!range) return await file.readFile();
      const parts: Buffer[] = [];
      for await (const part of file.createReadStream({ ...range, autoClose: false }))
        parts.push(part as Buffer);
      return Buffer.concat(parts);
    } finally {
      await file.close();
    }
  }

  async getToFile(key: string, filePath: string): Promise<void> {
    const path = await this.path(key);
    await mkdir(dirname(filePath), { recursive: true });
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    await pipeline(file.createReadStream(), createWriteStream(filePath));
  }

  async head(key: string): Promise<{ sizeBytes: number } | undefined> {
    try {
      const info = await lstat(await this.path(key));
      return info.isFile() ? { sizeBytes: info.size } : undefined;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw err;
    }
  }

  async signedUrl(key: string): Promise<string> {
    return pathToFileURL(await this.path(key)).href;
  }

  async delete(key: string): Promise<void> {
    await rm(await this.path(key), { force: true });
  }
}

export interface S3Settings {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export class S3Store implements ObjectStore {
  readonly kind = "s3";
  private readonly client: S3Client;
  private readonly bucket: string;
  private bucketReady: Promise<void> | undefined;

  constructor(settings: S3Settings) {
    this.bucket = settings.bucket;
    this.client = new S3Client({
      endpoint: settings.endpoint,
      region: settings.region,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
      // MinIO serves buckets as paths, not subdomains.
      forcePathStyle: true,
      // Bound connection setup without limiting large uploads.
      // https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/node-configuring-maxsockets.html
      requestHandler: { connectionTimeout: 5000 },
    });
  }

  /** Always issue a fresh request, even on a reused worker. */
  async check() {
    await this.prepareBucket(AbortSignal.timeout(8000));
    this.bucketReady = Promise.resolve();
  }

  private async prepareBucket(signal?: AbortSignal) {
    const options = { abortSignal: signal };
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }), options);
    } catch (err) {
      if (signal?.aborted) throw signal.reason;
      // https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadBucket.html
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status !== 404) throw err;
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }), options);
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        const name = (error as Error).name;
        if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") throw error;
      }
    }
  }

  /** Creates the bucket on first use, so a fresh MinIO needs no setup step. */
  private ensureBucket(): Promise<void> {
    this.bucketReady ??= this.prepareBucket().catch((err: unknown) => {
      // Forget the failure so the next call tries again instead of failing forever.
      this.bucketReady = undefined;
      throw err;
    });
    return this.bucketReady;
  }

  private async upload(
    key: string,
    body: Uint8Array | string,
    options?: PutOptions,
  ): Promise<void> {
    assertSafeKey(key);
    await this.ensureBucket();
    await new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: typeof body === "string" ? createReadStream(body) : body,
        ContentType: options?.contentType,
      },
    }).done();
  }

  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void> {
    return this.upload(key, body, options);
  }

  putFile(key: string, filePath: string, options?: PutOptions): Promise<void> {
    return this.upload(key, filePath, options);
  }

  async get(key: string, range?: { start: number; end: number }): Promise<Buffer> {
    assertSafeKey(key);
    await this.ensureBucket();
    const Range = range && `bytes=${range.start}-${range.end}`;
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range }),
    );
    if (!result.Body) throw new Error(`object ${key} has no body`);
    return Buffer.from(await result.Body.transformToByteArray());
  }

  async getToFile(key: string, filePath: string): Promise<void> {
    assertSafeKey(key);
    await this.ensureBucket();
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!(result.Body instanceof Readable)) throw new Error(`object ${key} has no readable body`);
    await mkdir(dirname(filePath), { recursive: true });
    await pipeline(result.Body, createWriteStream(filePath));
  }

  async head(key: string): Promise<{ sizeBytes: number; contentType?: string } | undefined> {
    assertSafeKey(key);
    await this.ensureBucket();
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { sizeBytes: result.ContentLength ?? 0, contentType: result.ContentType };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) return undefined;
      throw err;
    }
  }

  async signedUrl(key: string, expiresInSec: number): Promise<string> {
    assertSafeKey(key);
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: expiresInSec,
    });
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.ensureBucket();
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Resolve relative overrides from the Studio root, including when Next runs in apps/dashboard. */
export function studioDirectories(env: Record<string, string | undefined>, root: string) {
  return {
    embeddedDir: resolve(root, env.STUDIO_EMBEDDED_DIR || ".studio/pglite"),
    objectDir: resolve(root, env.STUDIO_OBJECT_DIR || ".studio/objects"),
    podcastDir: resolve(root, env.STUDIO_PODCAST_DIR || ".studio/podcasts"),
    clipDir: resolve(root, env.STUDIO_CLIP_DIR || ".studio/clips"),
    shortsDir: resolve(root, env.STUDIO_SHORTS_DIR || ".studio/shorts"),
  };
}

/** S3 when it is configured, the local disk otherwise. */
export function openObjectStore(
  config: Pick<Config, "s3">,
  diskRoot = ".studio/objects",
): ObjectStore {
  return config.s3 ? new S3Store(config.s3) : new DiskStore(diskRoot);
}
