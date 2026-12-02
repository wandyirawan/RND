import { esc } from "./esc.ts";
import { dueBadge, rupiah, dueInfo } from "../format.ts";
import type { Item } from "./items.ts";
import { modalButton } from "./items.ts";

/**
 * View Jadwal & Jatuh Tempo (#5) — timeline 3 kolom:
 * merah "Hari Ini & Terlambat", kuning "Mendatang & Tanpa Due Date",
 * hijau "Selesai (Done = Yes)" (strikethrough + greyed, window N hari).
 * Semua interpolasi user-data lewat esc().
 */

export type SchedCard = {
  id: number;
  item: string;
  deskripsi: string | null;
  kategori: string | null;
  vendor: string;
  total: number;
  dueDate: string | null;
  done: boolean;
};

/** Kelompokkan item ke 3 kolom timeline — urutan dalam kolom ditata di route. */
export function groupSchedule(items: Item[]): { red: SchedCard[]; yellow: SchedCard[]; green: SchedCard[] } {
  const card = (it: Item): SchedCard => ({
    id: it.id,
    item: it.item,
    deskripsi: it.deskripsi,
    kategori: it.kategori,
    vendor: it.vendor,
    total: it.total,
    dueDate: it.due_date,
    done: it.done === 1,
  });

  const red: SchedCard[] = [];
  const yellow: SchedCard[] = [];
  const green: SchedCard[] = [];

  for (const it of items) {
    if (it.done === 1) {
      green.push(card(it));
      continue;
    }
    const info = dueInfo(it.due_date, false);
    if (info.kind === "late" || info.kind === "today") red.push(card(it));
    else yellow.push(card(it)); // upcoming (H-n) atau tanpa due date
  }
  return { red, yellow, green };
}

function schedCard(c: SchedCard): string {
  const doneCls = c.done ? " r-sched-done" : "";
  return `<div class="r-sched-card${doneCls}">
  <div class="r-sched-top">
    <span class="badge badge-outline badge-sm">${esc(c.kategori || "—")}</span>
  </div>
  <div class="r-sched-item" title="${esc(c.item)}">${esc(c.item)}</div>
  ${c.deskripsi ? `<div class="r-sched-desc" title="${esc(c.deskripsi)}">${esc(c.deskripsi)}</div>` : ""}
  <div class="r-sched-vendor" title="${esc(c.vendor)}">${esc(c.vendor || "—")}</div>
  <div class="r-sched-foot">
    <span>${dueBadge(c.dueDate, c.done)}</span>
    <span class="r-num">${rupiah(c.total)}</span>
  </div>
</div>`;
}

function column(
  cls: string,
  title: string,
  count: number,
  cards: SchedCard[],
  note = "",
): string {
  const body = cards.length
    ? cards.map(schedCard).join("\n")
    : `<div class="r-sched-empty">Tidak ada item.</div>`;
  return `<section class="r-sched-col ${cls}">
  <div class="r-sched-head">
    <h2>${esc(title)}</h2>
    <span class="badge badge-sm badge-ghost">${count}</span>
  </div>
  ${note ? `<div class="r-sched-note">${esc(note)}</div>` : ""}
  <div class="r-sched-cards">
${body}
  </div>
</section>`;
}

/** Halaman jadwal penuh. doneDays = window "Selesai" (untuk catatan). */
export function schedulePage(
  groups: { red: SchedCard[]; yellow: SchedCard[]; green: SchedCard[] },
  canEdit: boolean,
  doneDays: number,
): string {
  return `<div class="r-row r-page-head">
  <p class="r-grow opacity-70">Timeline jatuh tempo — hari ini &amp; terlambat, mendatang (H-n), selesai.</p>
  ${canEdit
    ? modalButton({ url: "/items/new", label: "+ Item Baru", classes: "btn btn-primary btn-sm" })
    : `<span class="badge badge-ghost">Mode read-only</span>`}
</div>
<div class="r-sched-grid">
${column("r-col-red", "Hari Ini & Terlambat", groups.red.length, groups.red, "perlu ditindak sekarang")}
${column("r-col-yellow", "Mendatang & Tanpa Due Date", groups.yellow.length, groups.yellow)}
${column("r-col-green", "Selesai (Done = Yes)", groups.green.length, groups.green, `${doneDays} hari terakhir`)}
</div>`;
}
