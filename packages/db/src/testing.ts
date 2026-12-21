import { randomUUID } from "node:crypto";
import {
  ACTIVE_STATES,
  BrandId,
  REVIEW_CHECKS,
  UserId,
  WorkspaceId,
  type ActiveState,
  type ReviewScores,
  type VideoEvent,
  type VideoId,
} from "@studio/core";
import { saveArtifact } from "./artifacts";
import {
  LOCAL_OWNER_USER_ID,
  LOCAL_WORKSPACE_ID,
  connectPostgres,
  forWorkspace,
  openEmbedded,
  runAsOwner,
  type Db,
} from "./client";
import { migrate } from "./migrate";
import { listReviews, saveReview } from "./reviews";
import { DEMO_BRAND_ID, seedBuiltinStyles, seedDemo, seedDemoBrand } from "./seed";
import { applyVideoEvent, createVideo } from "./video-state";
import { addMembership, createWorkspace } from "./workspaces";

/**
 * A fresh database with the schema and the demo brand, bound to the local
 * workspace. Uses the connection's owner role so existing tests that truncate
 * tables or toggle triggers continue to pass unchanged.
 *
 * In memory by default. With STUDIO_TEST_DATABASE_URL set (`pnpm test:pg`) each
 * call makes its own throwaway database on that Postgres server instead, so the
 * same tests prove both drivers behave alike.
 */
export async function createTestDb(): Promise<Db> {
  const serverUrl = process.env.STUDIO_TEST_DATABASE_URL;
  const db = serverUrl ? await createThrowawayPostgres(serverUrl) : await openEmbedded();
  const local = forWorkspace(db, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID);
  await migrate(local);
  await seedDemo(local);
  return local;
}

export interface WorkspaceFixture {
  workspaceId: WorkspaceId;
  userId: UserId;
  brandId: BrandId;
  db: Db;
}

export interface TwoWorkspaces {
  /** Owner handle for setup, teardown, and catalog checks. */
  admin: Db;
  /** Unbound `studio_app` handle with no workspace or user setting. */
  unbound: Db;
  a: WorkspaceFixture;
  b: WorkspaceFixture;
  close(): Promise<void>;
}

const WORKSPACE_A_ID = WorkspaceId.parse("a0000000-0000-4000-8000-000000000001");
const WORKSPACE_B_ID = WorkspaceId.parse("b0000000-0000-4000-8000-000000000002");
const USER_A_ID = UserId.parse("user-a");
const USER_B_ID = UserId.parse("user-b");
const BRAND_A_ID = BrandId.parse("a1000000-0000-4000-8000-000000000001");
const BRAND_B_ID = BrandId.parse("b1000000-0000-4000-8000-000000000002");

function ownerView(db: Db): Db {
  return {
    driver: db.driver,
    query: (sql, params) => runAsOwner(db, (owner) => owner.query(sql, params)),
    exec: (sql) => runAsOwner(db, (owner) => owner.exec(sql)),
    transaction: (fn) => runAsOwner(db, (owner) => owner.transaction(fn)),
    close: () => db.close(),
  };
}

/**
 * Creates a fresh database with two isolated workspaces A and B, each seeded
 * with its own demo brand (sharing slug `demo` and the built-in styles).
 * `a.db`, `b.db`, and `unbound` all run strictly as `studio_app` so RLS is
 * enforced on both PGlite and Postgres.
 */
export async function createTwoWorkspaces(): Promise<TwoWorkspaces> {
  const serverUrl = process.env.STUDIO_TEST_DATABASE_URL;
  let admin: Db;
  let unbound: Db;
  let closeAll: () => Promise<void>;

  if (serverUrl) {
    const { db: ownerDb, url, drop } = await createThrowawayPostgresWithUrl(serverUrl);
    admin = ownerDb;
    unbound = connectPostgres(url, { appRole: true });
    closeAll = async () => {
      await unbound.close();
      await admin.close();
      await drop();
    };
  } else {
    const lite = await openEmbedded(undefined, { appRole: true });
    admin = ownerView(lite);
    unbound = {
      driver: lite.driver,
      query: (sql, params) => lite.query(sql, params),
      exec: (sql) => lite.exec(sql),
      transaction: (fn) => lite.transaction(fn),
      close: () => lite.close(),
    };
    closeAll = () => lite.close();
  }

  try {
    await migrate(admin);
    await seedBuiltinStyles(admin);
    await createWorkspace(admin, "Workspace A", WORKSPACE_A_ID);
    await createWorkspace(admin, "Workspace B", WORKSPACE_B_ID);
    await addMembership(admin, { workspaceId: WORKSPACE_A_ID, userId: USER_A_ID, role: "owner" });
    await addMembership(admin, { workspaceId: WORKSPACE_B_ID, userId: USER_B_ID, role: "owner" });

    const dbA = forWorkspace(unbound, WORKSPACE_A_ID, USER_A_ID);
    const dbB = forWorkspace(unbound, WORKSPACE_B_ID, USER_B_ID);
    await seedDemoBrand(dbA, { id: BRAND_A_ID, slug: "demo", name: "Tech in 24" });
    await seedDemoBrand(dbB, { id: BRAND_B_ID, slug: "demo", name: "Tech in 24" });

    return {
      admin,
      unbound,
      a: { workspaceId: WORKSPACE_A_ID, userId: USER_A_ID, brandId: BRAND_A_ID, db: dbA },
      b: { workspaceId: WORKSPACE_B_ID, userId: USER_B_ID, brandId: BRAND_B_ID, db: dbB },
      close: closeAll,
    };
  } catch (error) {
    await closeAll();
    throw error;
  }
}

async function createThrowawayPostgresWithUrl(serverUrl: string) {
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
    db,
    url: url.toString(),
    drop: () => onServer(`DROP DATABASE ${name} WITH (FORCE)`),
  };
}

async function createThrowawayPostgres(serverUrl: string): Promise<Db> {
  const { db, drop } = await createThrowawayPostgresWithUrl(serverUrl);
  return {
    ...db,
    close: async () => {
      await db.close();
      await drop();
    },
  };
}

/** Scores that pass every check. */
export const PASSING_SCORES: ReviewScores = Object.fromEntries(
  REVIEW_CHECKS.map((check) => [check, { score: 5, reason: "" }]),
) as ReviewScores;

/**
 * Does what the review stage does for a packaged video: saves a package,
 * stores a review of it, and tells the state machine the review is on file.
 * The video stays in `packaged`.
 */
export async function recordTestReview(
  db: Db,
  videoId: VideoId,
  scores: ReviewScores = PASSING_SCORES,
  mode: "dry_run" | "live" = "dry_run",
): Promise<void> {
  const { artifact } = await saveArtifact(db, {
    videoId,
    kind: "package",
    content: { title: "A test package" },
    createdBy: "test",
  });
  const attempt = (await listReviews(db, videoId)).length + 1;
  await saveReview(db, {
    videoId,
    attempt,
    packageArtifactId: artifact.id,
    scores,
    verdict: "pass",
    summary: "",
    reviewer: "test",
    mode,
    reviewerKind: mode === "live" ? "live" : "fixture",
  });
  await applyVideoEvent(db, videoId, { type: "review_recorded" }, { actor: "test" });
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
 * way the pipeline would, storing a real review on the way past the review
 * gate. Tests use this instead of writing a state directly, which the
 * database refuses anyway.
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
    // Scheduled fixtures back both live and dry-run metrics and dashboard tests.
    if (next === "reviewed")
      await recordTestReview(
        db,
        videoId,
        PASSING_SCORES,
        state === "scheduled" ? "live" : "dry_run",
      );
    await applyVideoEvent(db, videoId, STEP_INTO[next as keyof typeof STEP_INTO], {
      actor: "test",
    });
  }
  return videoId;
}
