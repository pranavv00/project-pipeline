import { z } from "zod";

export const PublishMode = z.enum(["dry_run", "live"]);
export type PublishMode = z.infer<typeof PublishMode>;

export const AgentMode = z.enum(["fixture", "live"]);
export type AgentMode = z.infer<typeof AgentMode>;

export const SourcesMode = z.enum(["fixture", "live"]);
export type SourcesMode = z.infer<typeof SourcesMode>;

export const Surface = z.enum(["desktop", "hosted"]);
export type Surface = z.infer<typeof Surface>;

/** An env var set to "" means the same as unset. */
const optional = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

/** Built-in VOICE_PROVIDER values. Keep accepting custom provider names. */
export const VOICE_PROVIDERS = ["fake", "say", "elevenlabs", "kokoro"] as const;

const EnvSchema = z.object({
  // Only the exact word "live" publishes for real. Unset or "" means dry_run, and
  // any other value, padded ones such as " live" or "live\n" included, is an
  // error at startup, not a guess. So this one is never trimmed.
  PUBLISH_MODE: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .pipe(PublishMode.default("dry_run")),
  STUDIO_PROVIDERS_FILE: optional,
  AGENT_MODE: optional.pipe(AgentMode.default("fixture")),
  SOURCES_MODE: optional.pipe(SourcesMode.default("fixture")),
  STUDIO_SURFACE: optional.pipe(Surface.default("desktop")),
  DATABASE_URL: optional,
  S3_ENDPOINT: optional,
  S3_REGION: optional.pipe(z.string().default("us-east-1")),
  S3_BUCKET: optional.pipe(z.string().default("studio")),
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  TEMPORAL_ADDRESS: optional.pipe(z.string().default("localhost:7233")),
  TEMPORAL_NAMESPACE: optional.pipe(z.string().default("default")),
  VOICE_PROVIDER: optional.pipe(z.string().default("fake")),
  EMBEDDINGS_PROVIDER: optional.pipe(z.string().default("fake")),
});

/**
 * Settings shared by every process. Account tokens and the vault key are not
 * here on purpose: only the publisher reads those.
 */
export interface Config {
  publishMode: PublishMode;
  providersFile?: string;
  agentMode: AgentMode;
  /** fixture replays recorded source responses; live polls the real APIs and feeds. */
  sourcesMode: SourcesMode;
  /** Which product surface this process runs as. Defaults to desktop. */
  surface: Surface;
  /** Unset means the embedded database. */
  databaseUrl: string | undefined;
  /** Unset means object storage on the local disk. */
  s3:
    | {
        endpoint: string;
        region: string;
        bucket: string;
        accessKeyId: string;
        secretAccessKey: string;
      }
    | undefined;
  temporal: { address: string; namespace: string };
  voiceProvider: string;
  embeddingsProvider: string;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const e = EnvSchema.parse(env);
  const s3 =
    e.S3_ENDPOINT && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY
      ? {
          endpoint: e.S3_ENDPOINT,
          region: e.S3_REGION,
          bucket: e.S3_BUCKET,
          accessKeyId: e.S3_ACCESS_KEY_ID,
          secretAccessKey: e.S3_SECRET_ACCESS_KEY,
        }
      : undefined;
  return {
    publishMode: e.PUBLISH_MODE,
    providersFile: e.STUDIO_PROVIDERS_FILE,
    agentMode: e.AGENT_MODE,
    sourcesMode: e.SOURCES_MODE,
    surface: e.STUDIO_SURFACE,
    databaseUrl: e.DATABASE_URL,
    s3,
    temporal: { address: e.TEMPORAL_ADDRESS, namespace: e.TEMPORAL_NAMESPACE },
    voiceProvider: e.VOICE_PROVIDER,
    embeddingsProvider: e.EMBEDDINGS_PROVIDER,
  };
}
