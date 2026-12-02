import { Hono } from "hono";
import { getDb } from "../db.ts";
import { getSession, hasRole } from "../auth.ts";
import { getItemStats } from "../stats.ts";
import { layout } from "../views/layout.ts";
import { dueBadge, rupiah } from "../format.ts";
import { esc } from "../views/esc.ts";
import type { Item } from "../views/items.ts";

/**
 * Dashboard (#4) — kartu ringkasan (daisyUI stat) + item terbaru.
 * Setiap kartu link ke daftar item dengan filter terkait. Read = public.
 */

export const dashboard = new Hono();

type StatCard = {
  label: string;
  value: string;
  desc: string;
  href: string;
  cls: string;
};

function statCard(card: StatCard): string {
  return `<a href="${card.href}" class="stat r-stat ${card.cls}">
  <div class="stat-title">${card.label}</div>
  <div class="stat-value r-stat-value">${card.value}</div>
  <div class="stat-desc">${card.desc}</div>
</a>`;
}

dashboard.get("/", (c) => {
  const user = getSession(c);
  const canEdit = !!user && hasRole(user.role, "editor");
  const stats = getItemStats();

  const cards = [
    statCard({
      label: "Total Item",
      value: String(stats.total),
      desc: "semua item procurement",
      href: "/items",
      cls: "",
    }),
    statCard({
      label: "Belum Selesai",
      value: String(stats.belum),
      desc: "perlu ditindak",
      href: "/items?status=belum",
      cls: "r-stat-warn",
    }),
    statCard({
      label: "Selesai",
      value: String(stats.selesai),
      desc: "sudah beres",
      href: "/items?status=selesai",
      cls: "r-stat-ok",
    }),
    statCard({
      label: "Jatuh Tempo",
      value: String(stats.terlambat),
      desc: "due date terlewat",
      href: "/items?status=due",
      cls: "r-stat-late",
    }),
    statCard({
      label: "Total Nilai",
      value: rupiah(stats.nilai),
      desc: "akumulasi procurement",
      href: "/items",
      cls: "",
    }),
  ].join("\n");

  const recent = getDb()
    .query<Item, []>("SELECT * FROM procurement_items ORDER BY id DESC LIMIT 5")
    .all();
  const recentRows = recent
    .map(
      (it) => `<tr>
      <td class="r-nowrap">${esc(it.date || "—")}</td>
      <td><span class="r-truncate" title="${esc(it.item)}">${esc(it.item)}</span></td>
      <td><span class="badge badge-outline badge-sm">${esc(it.kategori || "—")}</span></td>
      <td class="r-nowrap">${esc(it.vendor || "—")}</td>
      <td class="r-nowrap r-num">${rupiah(it.total)}</td>
      <td>${dueBadge(it.due_date, it.done === 1)}</td>
    </tr>`,
    )
    .join("\n");

  const recentCard = recent.length
    ? `<div class="card bg-base-100 r-shadow">
  <div class="card-body">
    <h2 class="card-title">Item Terbaru</h2>
    <div class="r-table-wrap">
      <table class="table table-sm">
        <thead><tr><th>Tanggal</th><th>Item</th><th>Kategori</th><th>Vendor</th><th>Total</th><th>Due</th></tr></thead>
        <tbody>
${recentRows}
        </tbody>
      </table>
    </div>
    <div class="card-actions"><a href="/items" class="btn btn-sm btn-outline">Lihat semua item →</a></div>
  </div>
</div>`
    : `<div class="card bg-base-100 r-shadow"><div class="card-body">
      <h2 class="card-title">Belum ada item</h2>
      <p>Mulai dengan menambah item procurement, atau import dari spreadsheet.</p>
      <div class="card-actions">
        ${canEdit
          ? `<a href="/items" class="btn btn-primary btn-sm">Ke Daftar Item →</a>`
          : `<a href="/items" class="btn btn-sm">Ke Daftar Item →</a>`}
      </div>
    </div></div>`;

  return c.html(
    layout({
      title: "Dashboard",
      active: "Dashboard",
      user: user?.email,
      role: user?.role,
      canEdit,
      stats,
      content: `<div class="stats shadow w-full r-stats-grid">
${cards}
</div>
${recentCard}`,
    }),
  );
});
