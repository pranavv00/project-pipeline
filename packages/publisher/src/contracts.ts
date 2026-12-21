import { createHash } from "node:crypto";
import {
  ArtifactId,
  AspectRatio,
  RenderedVideo,
  PASS_SCORE,
  type Clock,
  type PublishMode,
  type SourceItem,
  type VideoId,
} from "@studio/core";
import {
  getLatestArtifact,
  getVideoPosition,
  hasReviewOfCurrentPackage,
  listReviews,
  publishingMode,
  type Db,
  type Account,
  type Publication,
  type PublicationHold,
  type Queryable,
} from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { z } from "zod";

export const DeliveryPackage = z.object({
  title: z.string().min(1),
  description: z.string(),
  tags: z.array(z.string()),
  caption: z.string().min(1),
  thumbnailKey: z.string().min(1),
  styleVersion: z.string().min(1),
  renders: z.object({
    youtube: z.object({ aspect: AspectRatio, id: ArtifactId }),
    instagram: z.object({ aspect: AspectRatio, id: ArtifactId }).optional(),
  }),
});
export type DeliveryPackage = z.infer<typeof DeliveryPackage>;

/** Where a package goes: every platform it has a render for. */
export function destinations({ renders }: Pick<DeliveryPackage, "renders">) {
  return (["youtube", "instagram"] as const).flatMap((platform) => {
    const render = renders[platform];
    return render ? [{ platform, render }] : [];
  });
}

/** A short reference lets an ambiguous write be reconciled without disclosing internal IDs. */
export function marker(key: string) {
  return "[ref " + createHash("sha256").update(key).digest("hex").slice(0, 24) + "]";
}

/** Add reconciliation references before review so the published text matches the approval. */
export function prepareDelivery(id: VideoId, input: DeliveryPackage) {
  const data = DeliveryPackage.parse(input);
  for (const platform of ["youtube", "instagram"] as const) {
    const field = platform === "youtube" ? "description" : "caption";
    const suffix = marker(id + ":" + platform);
    if (!data[field].endsWith(suffix)) data[field] = (data[field] + "\n\n" + suffix).trimStart();
  }
  return data;
}

/** A review covers the exact package and every referenced render version. */
export async function approved(db: Queryable, id: VideoId, mode: PublishMode = publishingMode()) {
  if (!(await getVideoPosition(db, id)).reviewOnFile) return;
  const pkg = await getLatestArtifact(db, id, "package");
  const data = DeliveryPackage.safeParse(pkg?.content);
  if (!pkg || !data.success || !(await hasReviewOfCurrentPackage(db, id, { mode }))) return;
  const reviews = await listReviews(db, id);
  const latest = reviews.at(-1);
  const independent = reviews.findLast((r) => r.reviewerKind !== "operator");
  if (!latest || !independent || (mode === "live" && independent.reviewerKind !== "live")) return;
  for (const review of new Set([latest, independent])) {
    if (
      review.packageArtifactId !== pkg.id ||
      review.verdict !== "pass" ||
      review.minScore < PASS_SCORE ||
      (mode === "live" && review.mode !== "live")
    )
      return;
  }
  const media: Partial<Record<Account["platform"], RenderedVideo>> = {};
  for (const { platform, render: ref } of destinations(data.data)) {
    const render = await getLatestArtifact(db, id, "render", ref.aspect);
    const result = RenderedVideo.safeParse(render?.content);
    if (
      !render ||
      render.id !== ref.id ||
      !result.success ||
      result.data.aspect !== ref.aspect ||
      (render.storageKey && render.storageKey !== result.data.storageKey)
    )
      return;
    media[platform] = result.data;
  }
  return { id: pkg.id, data: data.data, media };
}

export interface Context {
  db: Db;
  clock: Clock;
  mode: PublishMode;
  store: ObjectStore;
  project: string;
  uploads: number;
  units: number;
  posts: number;
}
export interface Job {
  account: Account;
  publication: Publication;
  data: DeliveryPackage;
  media: RenderedVideo;
  file: string;
  cover: Buffer;
  guard: () => Promise<void>;
}
export interface Health {
  valid: boolean;
  permissions: boolean;
  ageDays: number;
  remaining: number;
  limit?: number;
}
export interface Channel {
  find(a: Account, key: string): Promise<string | undefined>;
  confirm(a: Account, id: string): Promise<Date | undefined>;
  health(a: Account): Promise<Health>;
  stats(a: Account, id: string): Promise<SourceItem["stats"]>;
}
export interface YouTube extends Channel {
  change(
    a: Account,
    id: string,
    kind: "title" | "cover",
    value: string,
    guard: () => Promise<void>,
  ): Promise<void>;
  upload(job: Job): Promise<string>;
  makePublic(job: Job, id: string): Promise<void>;
  thumbnail(job: Job, id: string): Promise<void>;
}
export interface Instagram extends Channel {
  create(job: Job): Promise<string>;
  ready(a: Account, id: string): Promise<boolean>;
  publish(job: Job, id: string): Promise<string>;
  discover(a: Account, username: string): Promise<SourceItem[]>;
}
export interface Adapters {
  youtube: YouTube;
  instagram: Instagram;
}
export type Failure = PublicationHold;
export class Fault extends Error {
  constructor(
    readonly kind: Failure,
    readonly detail?: string,
  ) {
    super(kind);
  }
}
