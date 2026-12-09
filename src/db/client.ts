import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type BetterSqlite3 from "better-sqlite3";
import { Pool, types as pgTypes, type PoolClient, type PoolConfig } from "pg";
import { SCHEMA_SQL } from "./schema";
import { PG_SCHEMA_SQL } from "./pg-schema";

// Parse PostgreSQL BIGINT (OID 20) and NUMERIC (OID 1700) into JS numbers
pgTypes.setTypeParser(20, (val) => parseInt(val, 10));
pgTypes.setTypeParser(1700, (val) => parseFloat(val));

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

export type DbInstance = DbExecutor;

const globalForDb = globalThis as unknown as {
  __deplorixSqlite?: BetterSqlite3.Database;
  __deplorixSqlitePath?: string;
  __deplorixPgPool?: Pool;
  __deplorixPgUrl?: string;
  __deplorixPgInitPromise?: Promise<void>;
};

function normalizeDatabaseUrl(raw: string | undefined): string {
  return (raw ?? "").replace(/\s+/g, "").replace(/^["']|["']$/g, "");
}

export function isPostgresConfigured(): boolean {
  if (process.env.DEPLORIX_DB_PATH) {
    return false;
  }
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  return Boolean(
    url &&
      !url.includes("YOUR_DB_PASSWORD") &&
      !url.includes("YOUR-DATABASE-PASSWORD") &&
      !url.includes("YOUR_PROJECT_REF") &&
      (url.startsWith("postgres://") || url.startsWith("postgresql://"))
  );
}

/**
 * Builds a pg PoolConfig that tolerates unencoded special characters (e.g. @, #, /, ?)
 * inside database passwords by falling back to structured connection fields when
 * WHATWG URL parsing fails with ERR_INVALID_URL.
 */
export function buildPgPoolConfig(rawUrl: string): PoolConfig {
  const url = normalizeDatabaseUrl(rawUrl);
  const useSsl = url.includes("supabase.co") || url.includes("supabase.com") || url.includes("sslmode=");
  const base: PoolConfig = {
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
  };

  try {
    const parsed = new URL(url);
    return {
      ...base,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 5432,
      database: parsed.pathname.replace(/^\//, "") || "postgres",
    };
  } catch {
    const match = url.match(
      /^postgres(?:ql)?:\/\/([^:]+):(.+)@([^:/?#]+)(?::(\d+))?(?:\/([^?#]*))?(?:\?.*)?$/
    );
    if (!match) {
      return { ...base, connectionString: url };
    }
    const [, rawUser, rawPass, host, portStr, dbName] = match;
    const safeDecode = (val: string) => {
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    };
    return {
      ...base,
      user: safeDecode(rawUser),
      password: safeDecode(rawPass),
      host,
      port: portStr ? Number(portStr) : 5432,
      database: dbName || "postgres",
    };
  }
}

export function resolveDbPath(): string {
  if (process.env.DEPLORIX_DB_PATH) {
    return process.env.DEPLORIX_DB_PATH;
  }
  // Vercel serverless filesystem under process.cwd() is read-only; fallback to /tmp
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return path.join(os.tmpdir(), "deplorix.db");
  }
  return path.join(process.cwd(), ".data", "deplorix.db");
}

function toPgSql(sql: string): string {
  let idx = 0;
  let out = "";
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== "\\") {
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === "?" && !inSingleQuote) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function wrapSqlite(raw: BetterSqlite3.Database): DbExecutor {
  return {
    async get<T>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      return raw.prepare(sql).get(...params) as T | undefined;
    },
    async all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      return raw.prepare(sql).all(...params) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const info = raw.prepare(sql).run(...params);
      return { changes: Number(info.changes) };
    },
    async exec(sql: string): Promise<void> {
      raw.exec(sql);
    },
  };
}

function wrapPgClient(client: Pool | PoolClient): DbExecutor {
  return {
    async get<T>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await client.query(toPgSql(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await client.query(toPgSql(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const res = await client.query(toPgSql(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  };
}

async function getSqliteRaw(): Promise<BetterSqlite3.Database> {
  const targetPath = resolveDbPath();
  if (globalForDb.__deplorixSqlite && globalForDb.__deplorixSqlitePath === targetPath) {
    return globalForDb.__deplorixSqlite;
  }

  if (globalForDb.__deplorixSqlite) {
    try {
      globalForDb.__deplorixSqlite.close();
    } catch {
      // ignore
    }
  }

  if (targetPath !== ":memory:") {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const { default: Database } = await import("better-sqlite3");
  const db = new Database(targetPath);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA_SQL);

  globalForDb.__deplorixSqlite = db;
  globalForDb.__deplorixSqlitePath = targetPath;
  return db;
}

async function getPgPool(): Promise<Pool> {
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (globalForDb.__deplorixPgPool && globalForDb.__deplorixPgUrl === url) {
    if (globalForDb.__deplorixPgInitPromise) {
      await globalForDb.__deplorixPgInitPromise;
    }
    return globalForDb.__deplorixPgPool;
  }

  if (globalForDb.__deplorixPgPool) {
    try {
      await globalForDb.__deplorixPgPool.end();
    } catch {
      // ignore
    }
  }

  const pool = new Pool(buildPgPoolConfig(url));

  globalForDb.__deplorixPgPool = pool;
  globalForDb.__deplorixPgUrl = url;
  globalForDb.__deplorixPgInitPromise = (async () => {
    const check = await pool.query(`SELECT to_regclass('public.audit_logs') AS tbl`);
    if (check.rows[0]?.tbl) {
      return;
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(72940120)`);
      const recheck = await client.query(`SELECT to_regclass('public.audit_logs') AS tbl`);
      if (!recheck.rows[0]?.tbl) {
        await client.query(PG_SCHEMA_SQL);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  })().catch((err) => {
    globalForDb.__deplorixPgInitPromise = undefined;
    throw err;
  });

  await globalForDb.__deplorixPgInitPromise;
  return pool;
}

export async function getDb(): Promise<DbExecutor> {
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    return wrapPgClient(pool);
  }
  return wrapSqlite(await getSqliteRaw());
}

export function closeDb(): void {
  if (globalForDb.__deplorixSqlite) {
    try {
      globalForDb.__deplorixSqlite.close();
    } catch {
      // ignore
    }
    globalForDb.__deplorixSqlite = undefined;
    globalForDb.__deplorixSqlitePath = undefined;
  }
  if (globalForDb.__deplorixPgPool) {
    void globalForDb.__deplorixPgPool.end().catch(() => {});
    globalForDb.__deplorixPgPool = undefined;
    globalForDb.__deplorixPgUrl = undefined;
    globalForDb.__deplorixPgInitPromise = undefined;
  }
}

export async function withTransaction<T>(fn: (db: DbExecutor) => Promise<T>): Promise<T> {
  if (isPostgresConfigured()) {
    const pool = await getPgPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(wrapPgClient(client));
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const raw = await getSqliteRaw();
  raw.exec("BEGIN IMMEDIATE;");
  try {
    const result = await fn(wrapSqlite(raw));
    raw.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      raw.exec("ROLLBACK;");
    } catch {
      // ignore
    }
    throw err;
  }
}
