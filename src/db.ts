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
  // Migration guard JALAN DULU: DB lama (#1) belum punya kolom `date` dll —
  // CREATE UNIQUE INDEX di schema.sql butuh kolom itu, jadi ALTER dulu.
  migrateProcurementItems(db);
  db.exec(SCHEMA_SQL);
}

/**
 * Migration guard untuk DB lama (#1 scaffold): procurement_items versi lama
 * belum punya kolom hasil desain import (#3) — schema.sql pakai
 * CREATE TABLE IF NOT EXISTS yang nggak bisa ALTER, jadi kolom kurang
 * ditambah di sini secara idempotent. DB baru dibuat lengkap → no-op.
 * Kolom legacy `notes` dari DB lama dibiarkan (tidak dipakai, ganti `remarks`).
 */
function migrateProcurementItems(db: Database): void {
  const exists = db
    .query<{ n: number }, []>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'procurement_items'",
    )
    .get()?.n;
  if (!exists) return; // DB baru → schema.sql buat tabel lengkap
  const cols = db
    .query<{ name: string }, []>("PRAGMA table_info(procurement_items)")
    .all()
    .map((r) => r.name);
  const wanted: [string, string][] = [
    ["date", "TEXT NOT NULL DEFAULT ''"],
    ["satuan", "TEXT"],
    ["total", "INTEGER NOT NULL DEFAULT 0"],
    ["payment", "TEXT"],
    ["remarks", "TEXT"],
  ];
  for (const [name, ddl] of wanted) {
    if (!cols.includes(name)) {
      db.exec(`ALTER TABLE procurement_items ADD COLUMN ${name} ${ddl}`);
    }
  }
}

/** DB utama app (singleton). Path dari DB_PATH, default ./rnd.db. */
export function getDb(): Database {
  if (!globalThis.__rndDb) {
    globalThis.__rndDb = openDb(process.env.DB_PATH ?? "./rnd.db");
  }
  return globalThis.__rndDb;
}
