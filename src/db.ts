import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";

/**
 * bun:sqlite tanpa ORM. Satu koneksi per proses, schema idempotent di-boot tiap start.
 */

declare global {
  // eslint-disable-next-line no-var
  var __rndDb: Database | undefined;
}

const SCHEMA_SQL = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

export function openDb(path: string): Database {
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  initSchema(db);
  return db;
}

/** Jalankan src/schema.sql (CREATE TABLE IF NOT EXISTS — aman diulang). */
export function initSchema(db: Database): void {
  db.exec(SCHEMA_SQL);
}

/** DB utama app (singleton). Path dari DB_PATH, default ./rnd.db. */
export function getDb(): Database {
  if (!globalThis.__rndDb) {
    globalThis.__rndDb = openDb(process.env.DB_PATH ?? "./rnd.db");
  }
  return globalThis.__rndDb;
}
