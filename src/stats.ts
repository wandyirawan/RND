import { getDb } from "./db.ts";

/**
 * Angka ringkasan procurement — dipakai dashboard, badge sidebar, dan
 * quick filter status. Satu query agregat, tanpa loop.
 */

export type ItemStats = {
  total: number;
  belum: number; // done = 0
  selesai: number; // done = 1
  terlambat: number; // belum selesai & due_date < hari ini
  nilai: number; // SUM(total), rupiah integer
  vendors: number; // vendor aktif (punya item belum selesai) — badge menu /vendors (#5)
};

type StatsRow = {
  total: number;
  belum: number | null;
  selesai: number | null;
  terlambat: number | null;
  nilai: number | null;
  vendors: number | null;
};

export function getItemStats(db = getDb()): ItemStats {
  const row = db
    .query<StatsRow, []>(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN done = 0 THEN 1 ELSE 0 END) AS belum,
         SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) AS selesai,
         SUM(CASE WHEN done = 0 AND due_date IS NOT NULL AND due_date <> ''
                  AND due_date < date('now') THEN 1 ELSE 0 END) AS terlambat,
         COALESCE(SUM(total), 0) AS nilai,
         (SELECT COUNT(DISTINCT vendor) FROM procurement_items
            WHERE done = 0 AND vendor <> '') AS vendors
       FROM procurement_items`,
    )
    .get()!;
  return {
    total: row.total,
    belum: row.belum ?? 0,
    selesai: row.selesai ?? 0,
    terlambat: row.terlambat ?? 0,
    nilai: row.nilai ?? 0,
    vendors: row.vendors ?? 0,
  };
}
