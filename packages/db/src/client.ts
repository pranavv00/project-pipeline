import { redact } from "@studio/core";
import { mkdir } from "node:fs/promises";
import { PGlite, types } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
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

export function connectPostgres(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });

  const wrap = (conn: pg.Pool | pg.PoolClient): Queryable => ({
    async query<T>(sql: string, params?: readonly unknown[]) {
      const result = await conn.query(sql, toParams(sql, params));
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
    async exec(sql) {
      await conn.query(sql);
    },
  });

  return {
    driver: "postgres",
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(wrap(client));
        await client.query("COMMIT");
        return out;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/**
 * Postgres compiled to WebAssembly, running inside this process.
 * Pass no directory for a throwaway in-memory database.
 * One process at a time may open a given directory.
 */
export async function openEmbedded(dataDir?: string): Promise<Db> {
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const lite = await PGlite.create({
    dataDir,
    extensions: { vector },
    parsers: {
      [types.INT8]: (value: string) => Number(value),
      [types.NUMERIC]: (value: string) => Number(value),
    },
  });

  const wrap = (conn: Pick<PGlite, "query" | "exec">): Queryable => ({
    async query<T>(sql: string, params?: readonly unknown[]) {
      const result = await conn.query<T>(sql, toParams(sql, params));
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async exec(sql) {
      await conn.exec(sql);
    },
  });

  return {
    driver: "pglite",
    ...wrap(lite),
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    close: () => lite.close(),
  };
}

/** Real Postgres when a URL is given, the embedded database otherwise. */
export async function openDb(options: { databaseUrl?: string; embeddedDir?: string }): Promise<Db> {
  if (options.databaseUrl) return connectPostgres(options.databaseUrl);
  return openEmbedded(options.embeddedDir ?? ".studio/pglite");
}
