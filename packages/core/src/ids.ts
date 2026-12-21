import { z } from "zod";

// Branded so a VideoId cannot be passed where a BrandId is expected.
export const WorkspaceId = z.uuid().brand<"WorkspaceId">();
export type WorkspaceId = z.infer<typeof WorkspaceId>;

/** Opaque text id supplied by the identity layer (desktop owner is `local-owner`). */
export const UserId = z.string().min(1).brand<"UserId">();
export type UserId = z.infer<typeof UserId>;

/** A user's role within a single workspace. */
export const Role = z.enum(["owner", "editor", "viewer"]);
export type Role = z.infer<typeof Role>;

export const BrandId = z.uuid().brand<"BrandId">();
export type BrandId = z.infer<typeof BrandId>;

export const AccountId = z.uuid().brand<"AccountId">();
export type AccountId = z.infer<typeof AccountId>;

export const StyleId = z.uuid().brand<"StyleId">();
export type StyleId = z.infer<typeof StyleId>;

export const CandidateId = z.uuid().brand<"CandidateId">();
export type CandidateId = z.infer<typeof CandidateId>;

export const VideoId = z.uuid().brand<"VideoId">();
export type VideoId = z.infer<typeof VideoId>;

export const ArtifactId = z.uuid().brand<"ArtifactId">();
export type ArtifactId = z.infer<typeof ArtifactId>;

export const PublicationId = z.uuid().brand<"PublicationId">();
export type PublicationId = z.infer<typeof PublicationId>;

/** URL-safe short name, used for brand folders in `brain/` and for CLI flags. */
export const Slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and dashes");
export type Slug = z.infer<typeof Slug>;
