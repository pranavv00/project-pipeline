import { DEFAULT_BRAIN_DIR } from "@studio/agents";
import { DEMO_BRAND_ID, runAsOwner, type Db } from "@studio/db";
import { readFile, readdir, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { noteFolder, writeNote } from "../learning/brain";
import type { Runtime } from "../runtime";
import { extendDemoSlots, installBrands, desks } from "./brands";
import { buildDesk, type WorldOptions } from "./build";
import { baseline, additions, removeRows, trackStore, type Inventory } from "./ownership";

const key = "simulated-demo-world-v1";
type Notes = Record<string, string>;
interface Manifest {
  slots?: Awaited<ReturnType<typeof extendDemoSlots>>;
  ids: Inventory;
  objects: string[];
  before: Notes;
  after: Notes;
  summary: string[];
}

// Track starter notes from addBrand and dry-run notes from the learning workflow.
// Keep keys relative to the same workspace for custom roots and the CLI.
// https://nodejs.org/api/fs.html#fspromisesreaddirpath-options
function missingFolder(error: NodeJS.ErrnoException): string[] {
  if (error.code === "ENOENT") return [];
  throw error;
}

async function notes(root: string) {
  const out: Notes = {};
  for (const slug of ["demo", ...desks.map((d) => d.slug)]) {
    if (slug !== "demo") {
      const folder = join(root, slug);
      for (const name of await readdir(folder).catch(missingFolder)) {
        if (name.endsWith(".md"))
          out[join(slug, name)] = await readFile(join(folder, name), "utf8");
      }
    }
    const folder = noteFolder(root, slug, "dry_run");
    const files = await readdir(folder, { recursive: true }).catch(missingFolder);
    for (const file of files) {
      if (!/^(lessons|topics-covered|reports\/\d{4}-W\d{2})\.md$/.test(file)) continue;
      out[relative(root, join(folder, file))] = await readFile(join(folder, file), "utf8");
    }
  }
  return out;
}
async function restore(root: string, before: Notes, after: Notes) {
  const current = await notes(root);
  for (const [file, body] of Object.entries(current)) {
    if (body !== after[file] || body === before[file]) continue;
    if (before[file] === undefined) await rm(join(root, file));
    else await writeNote(join(root, file), before[file]);
  }
}
async function summary(db: Db, ruled: number, ids: Inventory) {
  const counts = async (sql: string) => {
    const { rows } = await db.query<{ label: string; n: number }>(sql);
    return rows.map((r) => r.label + " " + r.n).join(", ");
  };
  return [
    "SIMULATED · dry_run · 6 brands · Tech in 24, " + desks.map((d) => d.name).join(", "),
    "Items read by source — " +
      (await counts(
        "SELECT source AS label,sum(fetched) AS n FROM scout_polls WHERE jsonb_build_array(id)::text NOT IN (SELECT k FROM before_scout_polls) GROUP BY source ORDER BY source",
      )),
    "Ideas ruled on — " + ruled,
    "Videos — " +
      (await counts(
        "SELECT state AS label,count(*) AS n FROM videos WHERE jsonb_build_array(id)::text NOT IN (SELECT k FROM before_videos) GROUP BY state ORDER BY state",
      )),
    "Posts — " +
      (await counts(
        "SELECT platform AS label,count(*) AS n FROM publications WHERE status='confirmed' AND jsonb_build_array(id)::text NOT IN (SELECT k FROM before_publications) GROUP BY platform ORDER BY platform",
      )),
    "Lessons — " + ids.lessons!.length,
  ];
}

/** Remove the recorded world. The owner bypasses row security, so every lookup names the workspace. */
async function resetWorld(db: Db): Promise<Manifest | undefined> {
  const { rows } = await db.query<{ id: string }>(
    "SELECT current_setting('app.workspace_id') AS id",
  );
  const workspace = rows[0]!.id;
  return runAsOwner(db, (owner) =>
    owner.transaction(async (tx) => {
      await tx.query("SELECT set_config('app.workspace_id',$1,true)", [workspace]);
      const previous = (
        await tx.query<{ value: Manifest }>(
          "SELECT value FROM system_flags WHERE workspace_id=$1 AND key=$2 FOR UPDATE",
          [workspace, key],
        )
      ).rows[0]?.value;
      if (!previous) return undefined;
      await removeRows(tx, previous.ids, workspace);
      if (previous.slots) {
        // Keep subsequent operator edits, including changes to other profile fields.
        await tx.query(
          `UPDATE brands SET profile=jsonb_set(profile,'{postingSlots}',$2::jsonb)
           WHERE id=$1 AND workspace_id=$4 AND profile->'postingSlots'=$3::jsonb`,
          [
            DEMO_BRAND_ID,
            JSON.stringify(previous.slots.before),
            JSON.stringify(previous.slots.after),
            workspace,
          ],
        );
      }
      await tx.query("DELETE FROM system_flags WHERE workspace_id=$1 AND key=$2", [workspace, key]);
      return previous;
    }),
  );
}

/** Build or remove a single, transactionally inventoried rehearsal in the operator database. */
export async function demoWorld(host: Runtime, options: WorldOptions = {}) {
  if (host.config.publishMode !== "dry_run")
    throw new Error("demo-world requires PUBLISH_MODE=dry_run");
  if (host.config.surface === "hosted")
    throw new Error("demo-world runs only on a desktop install");
  const days = options.days ?? 14;
  if (!Number.isSafeInteger(days) || days < 1)
    throw new Error("Use a positive whole number of days");
  const root = options.brainRoot ?? DEFAULT_BRAIN_DIR;
  const objects = new Set<string>();
  let before: Notes | undefined;
  if (options.reset) {
    const removed = await resetWorld(host.db);
    if (!removed) return ["No simulated world to reset."];
    await restore(root, removed.before, removed.after);
    for (const name of removed.objects) await host.store.delete(name);
    return ["Removed the simulated dry_run world."];
  }
  try {
    return await host.db.transaction(async (tx) => {
      // All nested activities share the outer snapshot, including baseline and manifest.
      // https://www.postgresql.org/docs/current/transaction-iso.html
      await tx.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const db: Db = { ...host.db, ...tx, transaction: (fn) => fn(tx) };
      const previous = (
        await db.query<{ value: Manifest }>(
          "SELECT value FROM system_flags WHERE key=$1 FOR UPDATE",
          [key],
        )
      ).rows[0]?.value;
      if (previous) return ["Already built. No changes.", ...previous.summary];
      if (
        (
          await db.query("SELECT 1 FROM accounts WHERE brand_id=$1 AND mode='live'", [
            DEMO_BRAND_ID,
          ])
        ).rows.length
      )
        throw new Error("Cannot simulate a connected live channel");
      await baseline(db);
      // Research prunes expired locks globally and resets source failures on success.
      // Preserve existing locks and the original desk's breaker counters.
      await db.exec(`CREATE TEMP TABLE saved_locks ON COMMIT DROP AS TABLE topic_locks;
 CREATE TEMP TABLE saved_breakers ON COMMIT DROP AS TABLE scout_breakers`);
      await db.query("UPDATE scout_breakers SET failures=0,retry_at=NULL WHERE brand_id=$1", [
        DEMO_BRAND_ID,
      ]);
      before = await notes(root);
      const now = host.clock.now();
      const store = trackStore(host.store, objects);
      let ruled = 0;
      const slots = await extendDemoSlots(db);
      for (const brand of await installBrands(db, root)) {
        ruled += await buildDesk({ log: host.log, db, store }, brand, options, now);
      }
      await db.exec(`INSERT INTO topic_locks SELECT * FROM saved_locks ON CONFLICT DO NOTHING;
 UPDATE scout_breakers b SET failures=s.failures,retry_at=s.retry_at FROM saved_breakers s
 WHERE (b.brand_id,b.source)=(s.brand_id,s.source)`);
      if (
        (
          await db.query(
            "SELECT 1 FROM video_events WHERE jsonb_build_array(video_id)::text IN (SELECT k FROM before_videos) AND jsonb_build_array(id)::text NOT IN (SELECT k FROM before_video_events) LIMIT 1",
          )
        ).rows.length
      )
        throw new Error("Simulation would change an operator video");
      const ids = await additions(db);
      // The manifest needs only files that changed. Keep unrelated notes out of the database.
      const after = await notes(root);
      const originals: Notes = {};
      for (const [file, body] of Object.entries(before)) {
        if (after[file] === body) delete after[file];
        else if (after[file] !== undefined) originals[file] = body;
      }
      const manifest: Manifest = {
        slots,
        ids,
        objects: [...objects],
        before: originals,
        after,
        summary: await summary(db, ruled, ids),
      };
      await db.query("INSERT INTO system_flags(key,value) VALUES($1,$2::jsonb)", [
        key,
        JSON.stringify(manifest),
      ]);
      return manifest.summary;
    });
  } catch (error) {
    if (before) await restore(root, before, await notes(root));
    for (const name of objects) await host.store.delete(name);
    throw error;
  }
}
