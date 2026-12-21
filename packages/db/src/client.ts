import { Surface, UserId, WorkspaceId, redact } from "@studio/core";
import { mkdir, mkdtemp, readdir, realpath, rename, rm, unlink, writeFile } from "node:fs/promises";
import { PGlite, types } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { join, sep } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";

/**
 * One small interface over two drivers: real Postgres for the running system
 * and embedded PGlite for tests and for runs with no Docker.
 *
 * Rules that keep the two drivers behaving the same:
 * - jsonb parameters are passed as `JSON.stringify(value)` with a `::jsonb` cast.
 * - vector parameters are passed through `toVector` with a `::vector` cast.
 * - Dates are sent as ISO strings (done here).
 * - bigint and numeric come back as JS numbers (done here).
 */
export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<T>>;
  /** Runs several statements with no parameters. */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  readonly driver: "postgres" | "pglite";
  /** Commits if `fn` resolves, rolls back if it throws. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** The tables' owner, for the few jobs `studio_app` may not do. */
export interface OwnerDb extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

type OwnerRunner = <T>(fn: (owner: OwnerDb) => Promise<T>) => Promise<T>;

const OWNER_EXEC = Symbol("studio.ownerExec");

type DbWithOwner = Db & { [OWNER_EXEC]?: OwnerRunner };

/**
 * Runs `fn` with the underlying connection's session role (outside `studio_app`)
 * for migrations, built-in styles, the service switch and removing the demo world.
 * Row security does not apply here, so the caller must name the workspace itself.
 * In hosted deployments where the login role itself is non-privileged, RESET ROLE
 * stays unprivileged.
 */
export function runAsOwner<T>(db: Db, fn: (owner: OwnerDb) => Promise<T>): Promise<T> {
  const runner = (db as DbWithOwner)[OWNER_EXEC];
  if (runner) return runner(fn);
  return fn(db);
}

/** Desktop's single local workspace and owner user id (seeded by migration 0023). */
export const LOCAL_WORKSPACE_ID = WorkspaceId.parse("00000000-0000-4000-8000-000000000001");
export const LOCAL_OWNER_USER_ID = UserId.parse("local-owner");

const APP_ROLE = "studio_app";
const SET_TRANSACTION_ONLY = /^\s*SET\s+TRANSACTION\s+[^;]+;?\s*$/i;

const toParam = (value: unknown): unknown => (value instanceof Date ? value.toISOString() : value);
// The review activity writes its JSON checkpoint directly through Queryable.
// Sanitize before either driver stores it, so replay and routing see the same answer.
function toParams(sql: string, params?: readonly unknown[]) {
  const values = params?.map(toParam);
  if (values && /^\s*insert\s+into\s+review_assessments\b/i.test(sql)) {
    return values.map((value) =>
      typeof value === "string" && value.trimStart().startsWith("{")
        ? JSON.stringify(redact(JSON.parse(value)))
        : value,
    );
  }
  return values;
}

/** The pgvector text form of an embedding. Use with a `::vector` cast. */
export function toVector(values: readonly number[]): string {
  return `[${values.join(",")}]`;
}

// pg returns int8 and numeric as strings by default. Our counts fit in a double.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

async function probeAppRole(conn: { query(sql: string): Promise<{ rows: unknown[] }> }): Promise<{
  isApp: boolean;
  hasRole: boolean;
}> {
  const { rows } = await conn.query(
    `SELECT current_user = '${APP_ROLE}' AS is_app,
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') AS has_role`,
  );
  const row = rows[0] as { is_app: boolean; has_role: boolean } | undefined;
  return { isApp: Boolean(row?.is_app), hasRole: Boolean(row?.has_role) };
}

export function connectPostgres(connectionString: string, options: { appRole?: boolean } = {}): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  const appRole = options.appRole ?? false;
  const switchedClients = new WeakSet<pg.PoolClient>();

  // SET ROLE per checked-out physical client (not inside pool.on('connect'), which
  // does not await async handlers) so app queries never run as the table owner.
  // https://www.postgresql.org/docs/current/sql-set.html
  async function ensureRole(client: pg.PoolClient) {
    if (!appRole || switchedClients.has(client)) return;
    const { isApp, hasRole } = await probeAppRole(client);
    if (isApp) {
      switchedClients.add(client);
      return;
    }
    if (hasRole) {
      await client.query(`SET ROLE ${APP_ROLE}`);
      switchedClients.add(client);
    }
  }

  const wrap = (conn: pg.PoolClient): Queryable => ({
    async query<T>(sql: string, params?: readonly unknown[]) {
      const result = await conn.query(sql, toParams(sql, params));
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
    async exec(sql) {
      await conn.query(sql);
    },
  });

  const withClient = async <T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await ensureRole(client);
      return await fn(client);
    } finally {
      client.release();
    }
  };

  const runInTx = async <T>(client: pg.PoolClient, fn: (tx: Queryable) => Promise<T>) => {
    await client.query("BEGIN");
    try {
      const out = await fn(wrap(client));
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    }
  };

  const ownerRunner: OwnerRunner = async (fn) => {
    const client = await pool.connect();
    try {
      const { rows } = await client.query<{ switched: boolean }>(
        "SELECT current_user <> session_user AS switched",
      );
      if (rows[0]?.switched) await client.query("RESET ROLE");
      const owner: OwnerDb = {
        ...wrap(client),
        transaction: (work) => runInTx(client, work),
      };
      return await fn(owner);
    } finally {
      // Destroy the owner client so a non-studio_app session never re-enters the pool.
      client.release(true);
    }
  };

  const db: DbWithOwner = {
    driver: "postgres",
    query: <T>(sql: string, params?: readonly unknown[]) =>
      withClient((client) => wrap(client).query<T>(sql, params)),
    exec: (sql) => withClient((client) => wrap(client).exec(sql)),
    transaction: (fn) => withClient((client) => runInTx(client, fn)),
    close: () => pool.end(),
    [OWNER_EXEC]: ownerRunner,
  };
  return db;
}

// Publish a nonempty directory atomically. Even two stale-lock cleaners can only
// unlink the exact owner they inspected, never a replacement owner's marker.
// https://nodejs.org/api/fs.html#fspromisesrenameoldpath-newpath
async function lockEmbedded(dir: string) {
  await mkdir(dir, { recursive: true });
  const lock = (await realpath(dir)) + ".lock";
  const pending = await mkdtemp(lock + "-");
  const program = (process.argv[1] ?? process.execPath).split(sep).slice(-4).join("-").slice(-120);
  const marker = process.pid + "-" + randomUUID() + "-" + program;
  try {
    await writeFile(join(pending, marker), "");
    for (;;) {
      try {
        await rename(pending, lock);
        return () => unlink(join(lock, marker));
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? ""))
          throw error;
      }
      const [owner] = await readdir(lock);
      if (!owner) continue;
      const match = /^(\d+)-[a-f0-9-]{36}-(.*)$/.exec(owner);
      if (!match) throw new Error("Unrecognized Studio database lock at " + lock);
      // Signal zero probes existence without interrupting the holder.
      // https://nodejs.org/api/process.html#processkillpid-signal
      try {
        process.kill(Number(match[1]), 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") {
          await rm(join(lock, owner), { force: true });
          continue;
        }
      }
      throw new Error(
        `Embedded database ${dir} is open in ${match[2]} (PID ${match[1]}). Stop it or point both processes at Postgres with DATABASE_URL.`,
      );
    }
  } finally {
    await rm(pending, { recursive: true, force: true });
  }
}

/**
 * Postgres compiled to WebAssembly, running inside this process.
 * Pass no directory for a throwaway in-memory database.
 * One process at a time may open a given directory.
 */
export async function openEmbedded(
  dataDir?: string,
  options: { appRole?: boolean } = {},
): Promise<Db> {
  const release = dataDir ? await lockEmbedded(dataDir) : undefined;
  const lite = await PGlite.create({
    dataDir,
    extensions: { vector },
    parsers: {
      [types.INT8]: (value: string) => Number(value),
      [types.NUMERIC]: (value: string) => Number(value),
    },
  }).catch(async (error: unknown) => {
    await release?.();
    throw error;
  });

  const appRole = options.appRole ?? false;
  let switched = false;

  // There is one session, and its role is shared. Work takes turns, so nothing else can run
  // while the owner's role is on. As with PGlite's own lock, never wait on `db` inside a transaction.
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = last.then(work);
    last = turn.catch(() => undefined);
    return turn;
  }

  async function ensureRole() {
    if (!appRole || switched) return;
    const { isApp, hasRole } = await probeAppRole(lite);
    if (isApp) {
      switched = true;
      return;
    }
    if (hasRole) {
      await lite.exec(`SET ROLE ${APP_ROLE}`);
      switched = true;
    }
  }

  const wrap = (conn: Pick<PGlite, "query" | "exec">): Queryable => ({
    async query<T>(sql: string, params?: readonly unknown[]) {
      const result = await conn.query<T>(sql, toParams(sql, params));
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async exec(sql) {
      await conn.exec(sql);
    },
  });

  if (appRole) await ensureRole();

  const asOwner: OwnerRunner = async (fn) => {
    const wasSwitched = switched;
    if (wasSwitched) {
      await lite.exec("RESET ROLE");
      switched = false;
    }
    try {
      const owner: OwnerDb = {
        ...wrap(lite),
        transaction: (work) => lite.transaction((tx) => work(wrap(tx))),
      };
      return await fn(owner);
    } finally {
      if (appRole) {
        const { hasRole } = await probeAppRole(lite);
        if (hasRole) {
          await lite.exec(`SET ROLE ${APP_ROLE}`);
          switched = true;
        }
      }
    }
  };

  const db: DbWithOwner = {
    driver: "pglite",
    query: <T>(sql: string, params?: readonly unknown[]) =>
      inTurn(async () => {
        await ensureRole();
        return wrap(lite).query<T>(sql, params);
      }),
    exec: (sql) =>
      inTurn(async () => {
        await ensureRole();
        return wrap(lite).exec(sql);
      }),
    transaction: (fn) =>
      inTurn(async () => {
        await ensureRole();
        return lite.transaction((tx) => fn(wrap(tx)));
      }),
    async close() {
      await lite.close();
      await release?.();
    },
    [OWNER_EXEC]: (fn) => inTurn(() => asOwner(fn)),
  };
  return db;
}

/**
 * Returns a `Db` whose every `query`, `exec`, and `transaction` sets
 * `app.workspace_id` and `app.user_id` with transaction-local `set_config(..., true)`.
 * Once the transaction commits or rolls back, the settings clear automatically so
 * pooled connections never carry one workspace into another request.
 * https://www.postgresql.org/docs/current/sql-set.html
 */
export function forWorkspace(db: Db, workspaceId: WorkspaceId, userId?: UserId): Db {
  const wsId = WorkspaceId.parse(workspaceId);
  const uid = userId === undefined ? "" : UserId.parse(userId);
  const ownerRunner = (db as DbWithOwner)[OWNER_EXEC];

  const bind = (tx: Queryable) =>
    tx.query(
      "SELECT set_config('app.workspace_id', $1, true), set_config('app.user_id', $2, true)",
      [wsId, uid],
    );

  const scoped: DbWithOwner = {
    driver: db.driver,
    query: <T>(sql: string, params?: readonly unknown[]) =>
      db.transaction(async (tx) => {
        await bind(tx);
        return tx.query<T>(sql, params);
      }),
    exec: (sql) =>
      db.transaction(async (tx) => {
        await bind(tx);
        return tx.exec(sql);
      }),
    transaction: (fn) =>
      db.transaction(async (inner) => {
        // Defer set_config past a leading SET TRANSACTION (used by demo-world for
        // REPEATABLE READ), because Postgres forbids queries before it.
        let bound = false;
        const ensureBound = async () => {
          if (bound) return;
          await bind(inner);
          bound = true;
        };
        const tx: Queryable = {
          async query<T>(sql: string, params?: readonly unknown[]) {
            if (!bound && !SET_TRANSACTION_ONLY.test(sql)) await ensureBound();
            return inner.query<T>(sql, params);
          },
          async exec(sql) {
            if (!bound && !SET_TRANSACTION_ONLY.test(sql)) await ensureBound();
            return inner.exec(sql);
          },
        };
        return fn(tx);
      }),
    close: () => db.close(),
    ...(ownerRunner ? { [OWNER_EXEC]: ownerRunner } : {}),
  };
  return scoped;
}

/**
 * Real Postgres when a URL is given, the embedded database otherwise.
 * App connections run as `studio_app` once migrated. On `desktop` (default) the
 * returned handle is bound to the local workspace; on `hosted` it is unbound and
 * sees no tenant rows until wrapped with `forWorkspace`.
 */
export async function openDb(options: {
  databaseUrl?: string;
  embeddedDir?: string;
  surface?: Surface;
}): Promise<Db> {
  const surface = Surface.parse(options.surface ?? "desktop");
  const db = options.databaseUrl
    ? connectPostgres(options.databaseUrl, { appRole: true })
    : await openEmbedded(options.embeddedDir ?? ".studio/pglite", { appRole: true });
  return surface === "desktop" ? forWorkspace(db, LOCAL_WORKSPACE_ID, LOCAL_OWNER_USER_ID) : db;
}
