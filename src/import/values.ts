/** Konversi nilai sel spreadsheet → tipe domain RND (ISO date, rupiah integer, qty+satuan). */

/** 25569 = jumlah hari 1970-01-01 → epoch Excel 1899-12-30. */
export function excelSerialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86_400_000);
  return new Date(ms).toISOString().slice(0, 10);
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function isoOf(y: number, m: number, d: number): string | null {
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Sel tanggal → "YYYY-MM-DD". Terima Date (exceljs), serial Excel,
 * ISO string, atau dd/mm/yyyy (gaya lokal; kalau bagian pertama > 12
 * dianggap mm/dd). Null kalau kosong/tidak bisa dibaca.
 */
export function toIsoDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) {
    return isoOf(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v === "number") return Number.isFinite(v) ? excelSerialToIso(v) : null;
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return isoOf(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})\b/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return b > 12 ? isoOf(Number(m[3]), a, b) : isoOf(Number(m[3]), b, a); // dd/mm vs mm/dd
  }
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Sel uang/angka → integer rupiah. Terima angka mentah (192647 / 192647.0)
 * dan string gaya sheet lama: "Rp413,293", "413.293", "1.234.567,89".
 * Heuristik pemisah (konteks lokal): grup 3 digit = ribuan, grup ≤2 = desimal.
 */
export function toRupiah(v: unknown): number | null {
  if (v == null || v === "" || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  let s = String(v).trim().replace(/^rp\s*/i, "").replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", "."); // 1.234.567,89
    else s = s.replace(/,/g, ""); // 1,234,567.89
  } else if (lastComma >= 0) {
    // "413,293" (grup 3) = ribuan lokal; "12,5" = desimal
    s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (lastDot >= 0) {
    // "413.293" (grup 3) = ribuan lokal; "192647.0" = desimal
    if (/\.\d{3}$/.test(s) && !/\.\d{4,}/.test(s)) s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Sel qty → { qty, satuan }. "2Kg"/"2 Kg"/"2kg" → 2 + "Kg";
 * angka polos → satuan null. Tidak bisa dibaca → null.
 */
export function toQty(v: unknown): { qty: number; satuan: string | null } | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return { qty: Math.round(v), satuan: null };
  const s = String(v).trim();
  const m = /^(\d+(?:[.,]\d+)?)\s*([a-zA-Z.]+)$/.exec(s);
  if (m) {
    const unit = m[2].replace(/\.$/, "");
    return {
      qty: Math.round(Number(m[1].replace(",", "."))),
      satuan: unit.charAt(0).toUpperCase() + unit.slice(1).toLowerCase(),
    };
  }
  const n = toRupiah(s);
  return n == null ? null : { qty: n, satuan: null };
}

/** Sel done → boolean. null = tidak bisa dibaca (kosong sudah difilter caller). */
export function toDone(v: unknown): boolean | null {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (["yes", "y", "ya", "true", "done", "1", "✓"].includes(s)) return true;
  if (["no", "n", "tidak", "false", "0", "-", "belum"].includes(s)) return false;
  return null;
}

/** Baris placeholder gaya template lama: "Item 3", "Task 2", "Product 1", ... */
export function isPlaceholderItem(item: string): boolean {
  return /^(item|task|product|todo|to do)\s*\d+$/i.test(item.trim());
}
