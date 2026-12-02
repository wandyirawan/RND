import { Hono } from "hono";
import { getDb } from "../db.ts";
import { getSession, hasRole } from "../auth.ts";
import { getItemStats } from "../stats.ts";
import { layout } from "../views/layout.ts";
import { schedulePage, groupSchedule, type SchedCard } from "../views/schedule.ts";
import type { Item } from "../views/items.ts";

/**
 * Jadwal & Jatuh Tempo (#5) — timeline 3 kolom.
 * Red = belum selesai & due hari ini/terlambat; yellow = belum selesai
 * mendatang (H-n) / tanpa due date; green = done dalam N hari terakhir
 * (window dari env RND_DONE_WINDOW_DAYS, default 30). Read = public.
 */

export const schedule = new Hono();

/** Window "Selesai" — hari. Env RND_DONE_WINDOW_DAYS, default 30. */
function doneWindowDays(): number {
  const n = Number.parseInt(process.env.RND_DONE_WINDOW_DAYS ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** Due date terdekat duluan; tanpa due date paling akhir. */
function dueSortKey(c: SchedCard): number {
  const raw = String(c.dueDate ?? "").trim();
  if (!raw) return Number.MAX_SAFE_INTEGER;
  const t = Date.parse(`${raw}T00:00:00`);
  return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
}

schedule.get("/", (c) => {
  const user = getSession(c);
  const stats = getItemStats();
  const days = doneWindowDays();

  // Belum selesai (semua) + selesai yang updated_at-nya dalam window N hari.
  const rows = getDb()
    .query<Item, [string]>(
      `SELECT * FROM procurement_items
       WHERE done = 0
          OR (done = 1 AND substr(COALESCE(updated_at, ''), 1, 10) >= ?)
       ORDER BY id ASC`,
    )
    .all(
      new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    );

  const groups = groupSchedule(rows);
  // Urutan dalam kolom: merah = paling terlambat dulu; kuning = due terdekat, tanpa due terakhir;
  // hijau = terbaru dulu (updated_at desc → id desc cukup).
  groups.red.sort((a, b) => dueSortKey(a) - dueSortKey(b));
  groups.yellow.sort((a, b) => dueSortKey(a) - dueSortKey(b));
  groups.green.reverse();

  return c.html(
    layout({
      title: "Jadwal & Jatuh Tempo",
      active: "Jadwal & Jatuh Tempo",
      user: user?.email,
      role: user?.role,
      canEdit: !!user && hasRole(user.role, "editor"),
      stats,
      content: schedulePage(groups, !!user && hasRole(user.role, "editor"), days),
    }),
  );
});
