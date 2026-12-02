/**
 * Helper tampilan: rupiah (integer tanpa desimal) + info due date.
 * Dipakai view dashboard & daftar item (#4).
 */

const rupiahFmt = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/** 1234500 → "Rp 1.234.500" (rupiah integer, tanpa desimal). */
export function rupiah(n: number | null | undefined): string {
  return rupiahFmt.format(Number(n ?? 0)).replace(/\u00a0/g, " ");
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Hari ini (zona lokal) sebagai epoch ms pada tengah malam. */
function todayStart(): number {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export type DueInfo =
  | { kind: "none" } // tanpa due_date
  | { kind: "done" } // sudah selesai
  | { kind: "late"; days: number } // terlambat X hari
  | { kind: "today" } // jatuh tempo hari ini
  | { kind: "upcoming"; days: number }; // H-n

/** Hitung status due_date satu item (done → selalu "done"). */
export function dueInfo(dueDate: string | null | undefined, done: boolean): DueInfo {
  if (done) return { kind: "done" };
  const raw = String(dueDate ?? "").trim();
  if (!raw) return { kind: "none" };
  const due = new Date(`${raw}T00:00:00`).getTime();
  if (Number.isNaN(due)) return { kind: "none" };
  const diff = Math.round((due - todayStart()) / DAY_MS);
  if (diff < 0) return { kind: "late", days: -diff };
  if (diff === 0) return { kind: "today" };
  return { kind: "upcoming", days: diff };
}

/** Badge daisyUI untuk due date — dipakai tabel & (nanti) jadwal #5. */
export function dueBadge(dueDate: string | null | undefined, done: boolean): string {
  const info = dueInfo(dueDate, done);
  const raw = String(dueDate ?? "").trim();
  switch (info.kind) {
    case "done":
      return `<span class="badge badge-success badge-sm">Selesai</span>`;
    case "none":
      return `<span class="badge badge-ghost badge-sm">—</span>`;
    case "late":
      return `<span class="badge badge-error badge-sm">Terlambat ${info.days} hari</span>`;
    case "today":
      return `<span class="badge badge-warning badge-sm">Hari ini</span>`;
    default:
      return `<span class="badge badge-ghost badge-sm">H-${info.days} · ${raw}</span>`;
  }
}
