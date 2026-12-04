import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "./schema";

export type DbInstance = Database.Database;

const globalForDb = globalThis as unknown as {
  __deplorixDb?: DbInstance;
  __deplorixDbPath?: string;
};

export function resolveDbPath(): string {
  if (process.env.DEPLORIX_DB_PATH) {
    return process.env.DEPLORIX_DB_PATH;
  }
  return path.join(process.cwd(), ".data", "deplorix.db");
}

export function getDb(): DbInstance {
  const targetPath = resolveDbPath();
  if (globalForDb.__deplorixDb && globalForDb.__deplorixDbPath === targetPath) {
    return globalForDb.__deplorixDb;
  }

  if (globalForDb.__deplorixDb) {
    try {
      globalForDb.__deplorixDb.close();
    } catch {
      // ignore close errors on rebind
    }
  }

  if (targetPath !== ":memory:") {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new Database(targetPath);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA_SQL);

  globalForDb.__deplorixDb = db;
  globalForDb.__deplorixDbPath = targetPath;
  return db;
}

export function closeDb(): void {
  if (globalForDb.__deplorixDb) {
    try {
      globalForDb.__deplorixDb.close();
    } catch {
      // ignore
    }
    globalForDb.__deplorixDb = undefined;
    globalForDb.__deplorixDbPath = undefined;
  }
}

export function withTransaction<T>(fn: (db: DbInstance) => T): T {
  const db = getDb();
  const tx = db.transaction(() => fn(db));
  return tx();
}
