import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile, copyFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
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
  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void>;
  /** Streams a file up, so a large render never sits in memory. */
  putFile(key: string, filePath: string, options?: PutOptions): Promise<void>;
  get(key: string): Promise<Buffer>;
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
    !key.startsWith("/") &&
    !key.includes("\\") &&
    !key.includes("\0") &&
    key.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
  if (!safe) throw new Error(`unsafe object key: ${JSON.stringify(key)}`);
}

export class DiskStore implements ObjectStore {
  readonly kind = "disk";
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string): string {
    assertSafeKey(key);
    const path = join(this.root, ...key.split("/"));
    // Belt and braces after assertSafeKey: the resolved path must sit inside the root.
    if (!path.startsWith(this.root + sep))
      throw new Error(`unsafe object key: ${JSON.stringify(key)}`);
    return path;
  }

  async put(key: string, body: Uint8Array): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async putFile(key: string, filePath: string): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await copyFile(filePath, path);
  }

  // async, so a bad key rejects the promise like every other method does.
  async get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  async getToFile(key: string, filePath: string): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    await copyFile(this.path(key), filePath);
  }

  async head(key: string): Promise<{ sizeBytes: number } | undefined> {
    try {
      const info = await stat(this.path(key));
      return info.isFile() ? { sizeBytes: info.size } : undefined;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw err;
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- async so a bad key rejects
  async signedUrl(key: string): Promise<string> {
    return pathToFileURL(this.path(key)).href;
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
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
    });
  }

  /** Creates the bucket on first use, so a fresh MinIO needs no setup step. */
  private ensureBucket(): Promise<void> {
    this.bucketReady ??= (async () => {
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      } catch {
        try {
          await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        } catch (err) {
          const name = (err as { name?: string }).name;
          // Another process created it between our two calls.
          if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") throw err;
        }
      }
    })().catch((err: unknown) => {
      // Forget the failure so the next call tries again instead of failing forever.
      this.bucketReady = undefined;
      throw err;
    });
    return this.bucketReady;
  }

  private async upload(
    key: string,
    body: Uint8Array | Readable,
    options?: PutOptions,
  ): Promise<void> {
    assertSafeKey(key);
    await this.ensureBucket();
    await new Upload({
      client: this.client,
      params: { Bucket: this.bucket, Key: key, Body: body, ContentType: options?.contentType },
    }).done();
  }

  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void> {
    return this.upload(key, body, options);
  }

  putFile(key: string, filePath: string, options?: PutOptions): Promise<void> {
    return this.upload(key, createReadStream(filePath), options);
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    await this.ensureBucket();
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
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

/** S3 when it is configured, the local disk otherwise. */
export function openObjectStore(
  config: Pick<Config, "s3">,
  diskRoot = ".studio/objects",
): ObjectStore {
  return config.s3 ? new S3Store(config.s3) : new DiskStore(diskRoot);
}
