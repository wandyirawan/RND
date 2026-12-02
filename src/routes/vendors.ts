import { Hono } from "hono";
import { getDb } from "../db.ts";
import { getSession, hasRole } from "../auth.ts";
import { getItemStats } from "../stats.ts";
import { layout } from "../views/layout.ts";
import { vendorPage, type VendorRekap } from "../views/vendors.ts";

/**
 * Rekap Vendor & Bayar (#5) — agregat per vendor: jumlah item, belum selesai,
 * total Rp (SUM(total)), urut nilai desc. Read = public (viewer/anonymous).
 * Link "Lihat item" per baris → /items?q=<vendor> (filter-link, keep simple).
 */

export const vendors = new Hono();

vendors.get("/", (c) => {
  const user = getSession(c);
  const stats = getItemStats();

  const rows = getDb()
    .query<VendorRekap, []>(
      `SELECT vendor,
         COUNT(*) AS items,
         SUM(CASE WHEN done = 0 THEN 1 ELSE 0 END) AS belum,
         COALESCE(SUM(total), 0) AS nilai
       FROM procurement_items
       GROUP BY vendor
       ORDER BY nilai DESC, vendor ASC`,
    )
    .all();

  return c.html(
    layout({
      title: "Rekap Vendor & Bayar",
      active: "Rekap Vendor & Bayar",
      user: user?.email,
      role: user?.role,
      canEdit: !!user && hasRole(user.role, "editor"),
      stats,
      content: vendorPage(rows),
    }),
  );
});
