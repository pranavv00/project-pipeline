import {
  ACTIVE_STATES,
  type ActiveState,
  type BrandId,
  type VideoEvent,
  type VideoId,
} from "@studio/core";
import { randomUUID } from "node:crypto";
import { connectPostgres, openEmbedded, type Db } from "./client";
import { migrate } from "./migrate";
import { DEMO_BRAND_ID, seedDemo } from "./seed";
import { applyVideoEvent, createVideo } from "./video-state";

/**
 * A fresh database with the schema and the demo brand.
 *
 * In memory by default. With STUDIO_TEST_DATABASE_URL set (`pnpm test:pg`) each
 * call makes its own throwaway database on that Postgres server instead, so the
 * same tests prove both drivers behave alike.
 */
export async function createTestDb(): Promise<Db> {
  const serverUrl = process.env.STUDIO_TEST_DATABASE_URL;
  const db = serverUrl ? await createThrowawayPostgres(serverUrl) : await openEmbedded();
  await migrate(db);
  await seedDemo(db);
  return db;
}

async function createThrowawayPostgres(serverUrl: string): Promise<Db> {
  const name = `studio_test_${randomUUID().replaceAll("-", "")}`;
  const onServer = async (sql: string) => {
    const admin = connectPostgres(serverUrl);
    try {
      await admin.exec(sql);
    } finally {
      await admin.close();
    }
  };
  await onServer(`CREATE DATABASE ${name}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const db = connectPostgres(url.toString());
  return {
    ...db,
    close: async () => {
      await db.close();
      await onServer(`DROP DATABASE ${name} WITH (FORCE)`);
    },
  };
}

const STEP_INTO: Record<Exclude<ActiveState, "candidate">, VideoEvent> = {
  approved: { type: "topic_approved" },
  scripted: { type: "script_written" },
  planned: { type: "scenes_planned" },
  rendered: { type: "render_completed" },
  packaged: { type: "package_built" },
  reviewed: { type: "review_passed" },
  scheduled: { type: "slot_assigned" },
};

/**
 * Creates a video and walks it to `state` through the state machine, the same
 * way the pipeline would. Tests use this instead of writing a state directly,
 * which the database refuses anyway.
 */
export async function createVideoAt(
  db: Db,
  state: ActiveState,
  options: { brandId?: BrandId; topic?: string } = {},
): Promise<VideoId> {
  const { videoId } = await createVideo(
    db,
    { brandId: options.brandId ?? DEMO_BRAND_ID, topic: options.topic ?? "A test topic" },
    { actor: "test" },
  );
  for (const next of ACTIVE_STATES.slice(1, ACTIVE_STATES.indexOf(state) + 1)) {
    await applyVideoEvent(db, videoId, STEP_INTO[next as keyof typeof STEP_INTO], {
      actor: "test",
    });
  }
  return videoId;
}
