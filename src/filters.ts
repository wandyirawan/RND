import type { Context } from "hono";
import type { StatusKey } from "./views/items.ts";

/**
 * Filter bersama untuk daftar item (#4) & export CSV (#5):
 * status (belum/selesai/due) + pencarian q. Satu sumber logic, dua pemakai.
 */

export const STATUSES: StatusKey[] = ["", "belum", "selesai", "due"];

/** Parse status + q dari query string (abaikan param lain). */
export function parseFilter(c: Context): { status: StatusKey; q: string } {
  const rawStatus = c.req.query("status") ?? "";
  const status = (STATUSES as string[]).includes(rawStatus) ? (rawStatus as StatusKey) : "";
  const q = (c.req.query("q") ?? "").trim().slice(0, 100);
  return { status, q };
}

/** LIKE pattern aman: escape \, %, _ di input user. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

/** Kondisi pencarian (item/vendor/kategori/deskripsi) + arg-nya. */
export function searchCond(q: string): { sql: string; args: string[] } {
  if (!q) return { sql: "", args: [] };
  const pat = likePattern(q);
  return {
    sql:
      `(item LIKE ? ESCAPE '\\' OR vendor LIKE ? ESCAPE '\\'` +
      ` OR kategori LIKE ? ESCAPE '\\' OR deskripsi LIKE ? ESCAPE '\\')`,
    args: [pat, pat, pat, pat],
  };
}

/** Kondisi status (done / jatuh tempo) — tanpa arg. */
export function statusCond(status: StatusKey): string {
  switch (status) {
    case "belum":
      return "done = 0";
    case "selesai":
      return "done = 1";
    case "due":
      return "done = 0 AND due_date IS NOT NULL AND due_date <> '' AND due_date < date('now')";
    default:
      return "";
  }
}

export function whereSql(conds: string[]): string {
  const active = conds.filter(Boolean);
  return active.length ? `WHERE ${active.join(" AND ")}` : "";
}
