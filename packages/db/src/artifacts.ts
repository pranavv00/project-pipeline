import { ArtifactId, ArtifactKind, VideoId } from "@studio/core";
import type { Db, Queryable } from "./client";
import { assertIdempotencyKey } from "./video-state";

export interface Artifact {
  id: ArtifactId;
  videoId: VideoId;
  kind: ArtifactKind;
  /** Tells siblings of one kind apart, such as the 9:16 and 16:9 renders. Empty when there is one. */
  variant: string;
  version: number;
  /** Structured artifacts: brief, script, scene plan, package. */
  content: unknown;
  /** Media artifacts: where the file sits in object storage. */
  storageKey: string | null;
  meta: Record<string, unknown>;
  createdBy: string;
  createdAt: Date;
}

export interface NewArtifact {
  videoId: VideoId;
  kind: ArtifactKind;
  variant?: string;
  content?: unknown;
  storageKey?: string;
  meta?: Record<string, unknown>;
  /** The stage that made it. */
  createdBy: string;
  /**
   * Set this from anything that can be retried. Saving the same key again
   * returns the artifact that already exists and adds no version.
   */
  idempotencyKey?: string;
}

interface ArtifactRow {
  id: string;
  video_id: string;
  kind: string;
  variant: string;
  version: number;
  content: unknown;
  storage_key: string | null;
  meta: Record<string, unknown>;
  created_by: string;
  created_at: Date;
}

const COLUMNS =
  "id, video_id, kind, variant, version, content, storage_key, meta, created_by, created_at";

function toArtifact(row: ArtifactRow): Artifact {
  return {
    id: ArtifactId.parse(row.id),
    videoId: VideoId.parse(row.video_id),
    kind: ArtifactKind.parse(row.kind),
    variant: row.variant,
    version: row.version,
    content: row.content,
    storageKey: row.storage_key,
    meta: row.meta,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at),
  };
}

/** Stores a new version of an artifact. Earlier versions are kept. */
export async function saveArtifact(
  db: Db,
  artifact: NewArtifact,
): Promise<{ artifact: Artifact; created: boolean }> {
  assertIdempotencyKey(artifact.idempotencyKey);
  const variant = artifact.variant ?? "";
  return db.transaction(async (tx) => {
    // Locking the video row makes two saves for one video take turns, so
    // they cannot both read the same latest version.
    await tx.query("SELECT 1 FROM videos WHERE id = $1 FOR UPDATE", [artifact.videoId]);

    if (artifact.idempotencyKey !== undefined) {
      const existing = await tx.query<ArtifactRow>(
        `SELECT ${COLUMNS} FROM artifacts WHERE video_id = $1 AND idempotency_key = $2`,
        [artifact.videoId, artifact.idempotencyKey],
      );
      if (existing.rows[0]) return { artifact: toArtifact(existing.rows[0]), created: false };
    }

    const inserted = await tx.query<ArtifactRow>(
      `INSERT INTO artifacts (video_id, kind, variant, version, content, storage_key, meta,
                              created_by, idempotency_key)
       SELECT $1, $2, $3, coalesce(max(version), 0) + 1, $4::jsonb, $5, $6::jsonb, $7, $8
         FROM artifacts WHERE video_id = $1 AND kind = $2 AND variant = $3
       RETURNING ${COLUMNS}`,
      [
        artifact.videoId,
        artifact.kind,
        variant,
        artifact.content === undefined ? null : JSON.stringify(artifact.content),
        artifact.storageKey ?? null,
        JSON.stringify(artifact.meta ?? {}),
        artifact.createdBy,
        artifact.idempotencyKey ?? null,
      ],
    );
    return { artifact: toArtifact(inserted.rows[0]!), created: true };
  });
}

/** The newest version of one kind of artifact, or undefined if there is none yet. */
export async function getLatestArtifact(
  db: Queryable,
  videoId: VideoId,
  kind: ArtifactKind,
  variant = "",
): Promise<Artifact | undefined> {
  const { rows } = await db.query<ArtifactRow>(
    `SELECT ${COLUMNS} FROM artifacts
      WHERE video_id = $1 AND kind = $2 AND variant = $3
      ORDER BY version DESC LIMIT 1`,
    [videoId, kind, variant],
  );
  return rows[0] ? toArtifact(rows[0]) : undefined;
}

/** Every version of every artifact of a video, oldest first. */
export async function listArtifacts(db: Queryable, videoId: VideoId): Promise<Artifact[]> {
  const { rows } = await db.query<ArtifactRow>(
    `SELECT ${COLUMNS} FROM artifacts WHERE video_id = $1 ORDER BY created_at, kind, variant, version`,
    [videoId],
  );
  return rows.map(toArtifact);
}
