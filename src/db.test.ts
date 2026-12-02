import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { openDb } from "./db.ts";

describe("db schema init", () => {
  const dir = mkdtempSync(join(tmpdir(), "rnd-test-"));
  const path = join(dir, "test.db");

  test("openDb membuat tabel users, sessions, procurement_items", () => {
    const db = openDb(path);
    const tables = db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    expect(tables).toContain("users");
    expect(tables).toContain("sessions");
    expect(tables).toContain("procurement_items");
  });

  test("idempotent — openDb lagi di file yang sama nggak error", () => {
    const db = openDb(path);
    const tables = db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    expect(tables.filter((t) => t === "users")).toHaveLength(1);
  });

  test("role CHECK admin|editor|viewer ditolak kalau di luar daftar", () => {
    const db = openDb(path);
    db.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(
      "a@rnd.dev",
      "hash",
      "admin",
    );
    expect(
      () =>
        db.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(
          "b@rnd.dev",
          "hash",
          "boss",
        ),
    ).toThrow();
  });

  test("email users unique", () => {
    const db = openDb(path);
    db.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(
      "c@rnd.dev",
      "hash",
      "admin",
    );
    expect(
      () =>
        db.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(
          "c@rnd.dev",
          "hash2",
          "viewer",
        ),
    ).toThrow();
  });

  test("harga integer (rupiah) tersimpan apa adanya", () => {
    const db = openDb(path);
    db.query(
      "INSERT INTO procurement_items (item, harga) VALUES (?, ?)",
    ).run("Keyboard mekanik", 350000);
    const row = db
      .query<{ harga: number }, []>("SELECT harga FROM procurement_items LIMIT 1")
      .get() as { harga: number };
    expect(row.harga).toBe(350000);
  });
});
