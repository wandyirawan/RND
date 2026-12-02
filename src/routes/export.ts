import { Hono } from "hono";
import type { SQLQueryBindings } from "bun:sqlite";
import { getDb } from "../db.ts";
import { parseFilter, searchCond, statusCond, whereSql } from "../filters.ts";

/**
 * Export CSV (#5) — GET /export.csv, semua kolom canonical (header sama dengan
 * format import, docs/IMPORT.md), nilai mentah (tanggal ISO, harga integer,
 * done = Yes/No). Ikut filter aktif ?status=&q=. Role: public (viewer pun boleh).
 */

export const exportCsv = new Hono();

/** Kolom & urutan header = format canonical import (round-trip dengan importer). */
const EXPORT_COLS = [
  "date",
  "item",
  "kategori",
  "deskripsi",
  "vendor",
  "qty",
  "satuan",
  "harga",
  "total",
  "payment",
  "done",
  "due_date",
  "remarks",
] as const;

/** Escape field RFC 4180: quote kalau ada koma/quote/newline, quote digandakan. */
export function csvField(value: unknown): string {
  const s = String(value ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** YYYYMMDD untuk nama file. */
function fileStamp(): string {
  return new Date().toISOString().slice(0, 10).replaceAll("-", "");
}

exportCsv.get("/export.csv", (c) => {
  const { status, q } = parseFilter(c);
  const search = searchCond(q);
  const conds = [search.sql, statusCond(status)];

  const rows = getDb()
    .query<Record<string, unknown>, SQLQueryBindings[]>(
      `SELECT ${EXPORT_COLS.join(", ")} FROM procurement_items ${whereSql(conds)}
       ORDER BY date ASC, id ASC`,
    )
    .all(...search.args);

  const lines = [EXPORT_COLS.join(",")];
  for (const row of rows) {
    lines.push(
      EXPORT_COLS.map((col) =>
        col === "done" ? (row.done === 1 ? "Yes" : "No") : csvField(row[col]),
      ).join(","),
    );
  }
  // BOM depan supaya Excel membaca UTF-8 (deskripsi dsb) dengan benar.
  const body = `\uFEFF${lines.join("\r\n")}\r\n`;

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="rnd-procurement-${fileStamp()}.csv"`,
    },
  });
});
