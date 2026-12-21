import type { Db, Queryable } from "@studio/db";
import type { ObjectStore } from "@studio/storage";

// Only constant identifiers from this list enter SQL. Composite keys use their JSON array form.
const keys: Record<string, string> = {
  review_assessments: "event_id",
  reviews: "id",
  metrics: "id",
  quota_ledger: "id",
  publications: "id",
  media_owners: "digest",
  alerts: "id",
  agent_runs: "id",
  video_progress: "video_id",
  video_events: "id",
  topic_locks: "video_id",
  artifacts: "id",
  videos: "id",
  lessons: "id",
  performance_runs: "brand_id,mode,batch",
  research_runs: "brand_id,day",
  scout_polls: "id",
  scout_reads: "brand_id,day,source,source_item_id",
  scout_breakers: "brand_id,source",
  candidates: "id",
  accounts: "id",
  brand_styles: "brand_id,style_id",
  styles: "id",
  brands: "id",
};
const keyOf = (table: string) => "jsonb_build_array(" + keys[table] + ")::text";
export type Inventory = Record<string, string[]>;

/** A repeatable-read snapshot keeps concurrent operator inserts out of the manifest. */
export async function baseline(db: Db) {
  for (const table of Object.keys(keys)) {
    await db.exec(
      `CREATE TEMP TABLE before_${table} ON COMMIT DROP AS SELECT ${keyOf(table)} AS k FROM ${table}`,
    );
  }
}

/** Record the precise additions, including brand-day agent calls without a video. */
export async function additions(db: Db) {
  const ids: Inventory = {};
  for (const table of Object.keys(keys)) {
    ids[table] = (
      await db.query<{ k: string }>(
        `SELECT ${keyOf(table)} AS k FROM ${table} EXCEPT SELECT k FROM before_${table}`,
      )
    ).rows.map((r) => r.k);
  }
  return ids;
}

/** The trigger that keeps each audit table append-only, lifted only for the scoped delete below. */
const APPEND_ONLY: Record<string, string | undefined> = {
  video_events: "video_events_append_only",
  quota_ledger: "protect_quota",
  reviews: "reviews_append_only",
};

/**
 * Remove one workspace's own set atomically. The list comes from a row that workspace can write,
 * and the owner bypasses row security, so every delete names the workspace too.
 * New foreign references abort the entire reset.
 * Only the tables' owner may lift a trigger, so `db` must be the owner's transaction.
 */
export async function removeRows(db: Queryable, ids: Inventory, workspace: string) {
  // The three audit tables are append-only. Take exclusive locks before the scoped
  // deletes. No other session can see a disabled trigger, even on rollback.
  // https://www.postgresql.org/docs/current/sql-altertable.html
  await db.exec("LOCK TABLE video_events, quota_ledger, reviews IN ACCESS EXCLUSIVE MODE");
  for (const table of Object.keys(keys)) {
    if (table === "videos") continue;
    const trigger = APPEND_ONLY[table];
    if (trigger) await db.exec(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
    const remove = `DELETE FROM ${table} WHERE ${keyOf(table)}=ANY($1::text[]) AND workspace_id=$2`;
    // A cleared video references its own package, so both sides must go in one statement.
    // https://www.postgresql.org/docs/current/queries-with.html
    if (table === "artifacts")
      await db.query(
        `WITH removed AS (${remove}) DELETE FROM videos WHERE ${keyOf("videos")}=ANY($3::text[]) AND workspace_id=$2`,
        [ids.artifacts, workspace, ids.videos],
      );
    else await db.query(remove, [ids[table], workspace]);
    if (trigger) await db.exec(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
  }
}

/** Track only new objects. Content-addressed voice lines may already belong to another run. */
export function trackStore(store: ObjectStore, created: Set<string>): ObjectStore {
  const remember = async (key: string) => {
    if (!created.has(key) && !(await store.head(key))) created.add(key);
  };
  return {
    kind: store.kind,
    head: store.head.bind(store),
    delete: store.delete.bind(store),
    get: store.get.bind(store),
    getToFile: store.getToFile.bind(store),
    signedUrl: store.signedUrl.bind(store),
    async put(key, body, opts) {
      await remember(key);
      await store.put(key, body, opts);
    },
    async putFile(key, path, opts) {
      await remember(key);
      await store.putFile(key, path, opts);
    },
  };
}
