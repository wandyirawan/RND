-- RND schema — idempotent, dijalankan tiap boot (CREATE TABLE IF NOT EXISTS).
-- Uang = rupiah integer (tanpa desimal). Waktu = TEXT ISO.

CREATE TABLE IF NOT EXISTS users (
  email         TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);

-- Desain kolom = format canonical import (issue #3, lihat docs/IMPORT.md).
-- `item` = nama (baris pertama), `deskripsi` = isi multiline lengkap.
-- Uang = rupiah integer (tanpa desimal). Tanggal = TEXT ISO (YYYY-MM-DD).
CREATE TABLE IF NOT EXISTS procurement_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL DEFAULT '',
  item       TEXT NOT NULL,
  kategori   TEXT,
  deskripsi  TEXT,
  vendor     TEXT NOT NULL DEFAULT '',
  qty        INTEGER NOT NULL DEFAULT 1,
  satuan     TEXT,
  harga      INTEGER NOT NULL DEFAULT 0,
  total      INTEGER NOT NULL DEFAULT 0,
  payment    TEXT,
  done       INTEGER NOT NULL DEFAULT 0,
  due_date   TEXT,
  remarks    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_procurement_done ON procurement_items(done);
CREATE INDEX IF NOT EXISTS idx_procurement_due ON procurement_items(due_date);
-- Kunci idempoten upsert import: (item, vendor, date).
CREATE UNIQUE INDEX IF NOT EXISTS idx_procurement_key
  ON procurement_items(item, vendor, date);
