/**
 * Importer procurement — canonical (sheet `Procurement`, strict) dan toleran
 * (sheet lama `Rekap`, alias kolom otomatis). Upsert idempoten by
 * (item, vendor, date). Desain lengkap: docs/IMPORT.md.
 */
import type { Database } from "bun:sqlite";
import { readCsv, readXlsx, type Grid } from "./read.ts";
import { isPlaceholderItem, toDone, toIsoDate, toQty, toRupiah } from "./values.ts";

export type Field =
  | "date"
  | "item"
  | "kategori"
  | "vendor"
  | "qty"
  | "satuan"
  | "harga"
  | "total"
  | "payment"
  | "done"
  | "due_date"
  | "remarks";

/** Alias kolom untuk mode toleran (header normalized: lowercase, spasi). */
const ALIASES: Record<Field, string[]> = {
  date: ["date", "tanggal"],
  item: ["item", "nama item", "barang"],
  kategori: ["jenis", "kategori"],
  vendor: ["detail vendor", "vendor", "supplier"],
  qty: ["qty", "quantity", "jumlah"],
  satuan: ["satuan", "unit"],
  harga: ["price", "harga", "harga satuan"],
  total: ["total"],
  payment: ["payment", "pembayaran", "bukti bayar", "bukti"],
  done: ["done yes or no", "done", "status"],
  due_date: ["due date", "deadline"],
  remarks: ["remarks", "remark", "catatan", "note", "notes", "more info"],
};

export type Mapping = Partial<Record<Field, number>>;

const normHeader = (s: unknown): string =>
  String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Petakan satu baris header → kolom per field. null kalau `item` tak ketemu. */
function mapHeader(row: unknown[]): Mapping | null {
  const map: Mapping = {};
  for (let col = 0; col < row.length; col++) {
    const h = normHeader(row[col]);
    if (!h) continue;
    let best: Field | null = null;
    let bestLen = 0;
    for (const [field, aliases] of Object.entries(ALIASES) as [Field, string[]][]) {
      if (map[field] != null) continue;
      for (const alias of aliases) {
        // exact > prefix (terpanjang menang): "detail vendor" sebelum "vendor",
        // "done (yes or no)" → "done yes or no" sebelum "done".
        if (h === alias || (h.startsWith(`${alias} `) && alias.length > bestLen)) {
          best = field;
          bestLen = alias.length;
        }
      }
    }
    if (best) map[best] = col;
  }
  return map.item != null ? map : null;
}

const isCanonicalMap = (m: Mapping): boolean => m.item != null && m.kategori != null;

export type ImportReport = {
  file: string;
  mode: "canonical" | "toleran";
  sheet: string;
  headerRow: number;
  inserted: number;
  updated: number;
  skipped: number;
  skipReasons: Record<string, number>;
  skipSamples: string[];
  warnings: string[];
  errors: { row: number; cell: string; message: string }[];
};

type ParsedRow = {
  date: string;
  item: string;
  kategori: string | null;
  deskripsi: string | null;
  vendor: string;
  qty: number;
  satuan: string | null;
  harga: number;
  total: number;
  payment: string | null;
  done: boolean;
  due_date: string | null;
  remarks: string | null;
};

const str = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

/** Baris pertama non-kosong jadi `item`, seluruh isi (multiline) jadi `deskripsi`. */
function splitItem(v: unknown): { item: string; deskripsi: string | null } | null {
  const full = str(v);
  if (full == null) return null;
  const lines = full.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  return { item: lines[0], deskripsi: lines.length > 1 ? lines.join("\n") : null };
}

function firstDataRow(grid: Grid, startRow: number): { map: Mapping; headerRow: number } | null {
  for (let r = startRow - 1; r < Math.min(grid.rows.length, 20); r++) {
    const map = mapHeader(grid.rows[r] ?? []);
    if (map) return { map, headerRow: r + 1 };
  }
  return null;
}

/** Pilih sheet toleran: `Rekap` dulu, lalu sheet mana pun yang headernya dikenali. */
function pickTolerantSheet(grids: Grid[]): { grid: Grid; headerRow: number; map: Mapping } | null {
  const ordered = [...grids.filter((g) => /^rekap$/i.test(g.name)), ...grids.filter((g) => !/^rekap$/i.test(g.name))];
  for (const grid of ordered) {
    const found = firstDataRow(grid, 1);
    if (found && isCanonicalMap(found.map)) return { grid, ...found };
  }
  return null;
}

export async function importFile(db: Database, path: string): Promise<ImportReport> {
  const lower = path.toLowerCase();
  const grids = lower.endsWith(".csv") ? await readCsv(path) : await readXlsx(path);
  if (grids.length === 0) throw new Error(`File kosong / tidak terbaca: ${path}`);

  // Canonical: sheet `Procurement` (header baris 1) — atau CSV dengan header canonical.
  let mode: "canonical" | "toleran";
  let grid: Grid;
  let map: Mapping;
  let headerRow: number;

  const canonicalSheet = grids.find((g) => /^procurement$/i.test(g.name));
  if (canonicalSheet) {
    const found = firstDataRow(canonicalSheet, 1);
    if (!found || !isCanonicalMap(found.map)) {
      throw new Error(`Sheet "Procurement" tidak punya header canonical (butuh minimal item & kategori).`);
    }
    mode = "canonical";
    grid = canonicalSheet;
    map = found.map;
    headerRow = found.headerRow;
  } else {
    const picked = pickTolerantSheet(grids);
    if (!picked) throw new Error(`Tidak ada sheet dengan header yang dikenali (butuh kolom Item).`);
    // xlsx di luar sheet `Procurement` = sheet lama → selalu mode toleran
    // (CSV tanpa sheet name: header canonical tetap dianggap canonical).
    mode = lower.endsWith(".csv") && isCanonicalMap(picked.map) ? "canonical" : "toleran";
    grid = picked.grid;
    map = picked.map;
    headerRow = picked.headerRow;
  }

  const report: ImportReport = {
    file: path,
    mode,
    sheet: grid.name,
    headerRow,
    inserted: 0,
    updated: 0,
    skipped: 0,
    skipReasons: {},
    skipSamples: [],
    warnings: [],
    errors: [],
  };

  const cell = (r: unknown[], f: Field): unknown => (map[f] == null ? null : r[map[f]!]);

  const upsert = db.transaction(() => {
    for (let i = headerRow; i < grid.rows.length; i++) {
      const row = grid.rows[i] ?? [];
      const rowNo = i + 1; // nomor baris sesuai sheet/Excel (1-based)
      const { item, deskripsi } = splitItem(cell(row, "item")) ?? { item: "", deskripsi: null };

      if (item === "") {
        const anyValue = row.some((c) => c != null && String(c).trim() !== "");
        if (!anyValue) {
          // baris benar-benar kosong (termasuk sisa area Excel) → skip diam-diam
          skip(report, rowNo, "baris kosong");
          continue;
        }
        if (mode === "canonical") {
          err(report, rowNo, "item", "wajib diisi");
          continue;
        }
        skip(report, rowNo, "tanpa item");
        continue;
      }
      if (mode === "toleran" && isPlaceholderItem(item)) {
        skip(report, rowNo, `placeholder "${item}"`);
        continue;
      }

      const parsed = parseRow(row, cell, mode, rowNo, item, deskripsi, report);
      if (!parsed) continue; // error sudah dicatat

      if (applyUpsert(db, parsed)) report.inserted++;
      else report.updated++;
    }
  });
  upsert();
  return report;
}

function skip(r: ImportReport, rowNo: number, reason: string): void {
  r.skipped++;
  r.skipReasons[reason] = (r.skipReasons[reason] ?? 0) + 1;
  if (r.skipSamples.length < 5) r.skipSamples.push(`baris ${rowNo}: ${reason}`);
}

function err(r: ImportReport, rowNo: number, cell: string, message: string): void {
  r.errors.push({ row: rowNo, cell, message });
}

/** Konversi seluruh sel satu baris → ParsedRow; null kalau ada hard error (canonical). */
function parseRow(
  row: unknown[],
  cell: (r: unknown[], f: Field) => unknown,
  mode: "canonical" | "toleran",
  rowNo: number,
  item: string,
  deskripsi: string | null,
  r: ImportReport,
): ParsedRow | null {
  const soft = mode === "toleran";
  const fail = (f: Field, message: string): null => {
    err(r, rowNo, f, message);
    return null;
  };

  const p: ParsedRow = {
    date: "",
    item,
    kategori: null,
    deskripsi,
    vendor: "",
    qty: 1,
    satuan: null,
    harga: 0,
    total: 0,
    payment: null,
    done: false,
    due_date: null,
    remarks: null,
  };

  // --- teks ---
  p.kategori = str(cell(row, "kategori"));
  p.vendor = str(cell(row, "vendor")) ?? "";
  p.payment = str(cell(row, "payment"));
  p.remarks = str(cell(row, "remarks"));
  p.satuan = str(cell(row, "satuan"));

  // --- tanggal ---
  const dateRaw = cell(row, "date");
  p.date = toIsoDate(dateRaw) ?? "";
  if (p.date === "" && dateRaw != null && dateRaw !== "") {
    fail("date", `tanggal tidak terbaca: ${JSON.stringify(dateRaw)}`);
    if (!soft) return null;
  }
  const dueRaw = cell(row, "due_date");
  p.due_date = toIsoDate(dueRaw);
  if (dueRaw != null && dueRaw !== "" && p.due_date == null) {
    fail("due_date", `tanggal tidak terbaca: ${JSON.stringify(dueRaw)}`);
    if (!soft) return null;
  }

  // --- qty + satuan ("2Kg" → 2 + Kg) ---
  const qtyRaw = cell(row, "qty");
  const qty = toQty(qtyRaw);
  if (qty == null) {
    const empty = qtyRaw == null || qtyRaw === "";
    if (!empty) fail("qty", `qty tidak terbaca: ${JSON.stringify(qtyRaw)}`);
    if (!soft && !empty) return null;
    // kosong → default qty 1
  } else {
    p.qty = qty.qty;
    if (p.satuan == null) p.satuan = qty.satuan;
  }

  // --- harga ---
  const hargaRaw = cell(row, "harga");
  const harga = toRupiah(hargaRaw);
  if (harga == null) {
    const empty = hargaRaw == null || hargaRaw === "";
    if (!empty) fail("harga", `harga tidak terbaca: ${JSON.stringify(hargaRaw)}`);
    if (!soft && !empty) return null;
    // kosong → default harga 0
  } else {
    p.harga = harga;
  }

  // --- total: kosong/0 → harga × qty ---
  const totalRaw = cell(row, "total");
  const total = toRupiah(totalRaw);
  p.total = total == null || total === 0 ? p.harga * p.qty : total;

  // --- done ---
  const doneRaw = cell(row, "done");
  const done = toDone(doneRaw);
  if (done == null) {
    const empty = doneRaw == null || doneRaw === "";
    if (!empty) fail("done", `harus Yes/No, dapat: ${JSON.stringify(doneRaw)}`);
    if (!soft && !empty) return null;
    // kosong → default false
  } else {
    p.done = done;
  }

  // --- required check (kedua mode) ---
  if (p.kategori == null) {
    fail("kategori", "wajib diisi");
    if (!soft) return null;
  }

  return p;
}

/** Upsert idempoten by (item, vendor, date). true = insert baru. */
function applyUpsert(db: Database, p: ParsedRow): boolean {
  const select = db.query<{ id: number }, [string, string, string]>(
    `SELECT id FROM procurement_items
     WHERE item = ?1 AND IFNULL(vendor, '') = ?2 AND IFNULL(date, '') = ?3`,
  );
  const existing = select.get(p.item, p.vendor, p.date);

  if (existing) {
    db.query(
      `UPDATE procurement_items SET
         kategori = ?2, deskripsi = ?3, vendor = ?4, qty = ?5, satuan = ?6,
         harga = ?7, total = ?8, payment = ?9, done = ?10, due_date = ?11,
         remarks = ?12, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ?1`,
    ).run(
      existing.id,
      p.kategori,
      p.deskripsi,
      p.vendor,
      p.qty,
      p.satuan,
      p.harga,
      p.total,
      p.payment,
      p.done ? 1 : 0,
      p.due_date,
      p.remarks,
    );
    return false;
  }

  db.query(
    `INSERT INTO procurement_items
       (date, item, kategori, deskripsi, vendor, qty, satuan, harga, total, payment, done, due_date, remarks)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
  ).run(
    p.date,
    p.item,
    p.kategori,
    p.deskripsi,
    p.vendor,
    p.qty,
    p.satuan,
    p.harga,
    p.total,
    p.payment,
    p.done ? 1 : 0,
    p.due_date,
    p.remarks,
  );
  return true;
}

/** Ringkasan laporan untuk stdout (CLI). */
export function formatReport(r: ImportReport): string {
  const lines: string[] = [];
  lines.push(`📄 ${r.file} — sheet "${r.sheet}" (mode ${r.mode}, header baris ${r.headerRow})`);
  lines.push(`✅ ${r.inserted} inserted, ${r.updated} updated, ${r.skipped} skipped, ${r.errors.length} error`);
  for (const [reason, n] of Object.entries(r.skipReasons)) lines.push(`   ⏭  ${n}× skip — ${reason}`);
  for (const s of r.skipSamples) lines.push(`   · ${s}`);
  for (const w of r.warnings) lines.push(`   ⚠️  ${w}`);
  for (const e of r.errors) lines.push(`   ❌ baris ${e.row} kolom "${e.cell}": ${e.message}`);
  return lines.join("\n");
}
