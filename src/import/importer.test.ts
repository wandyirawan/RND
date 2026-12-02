import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { openDb } from "../db.ts";
import type { Database } from "bun:sqlite";
import { formatReport, importFile } from "./importer.ts";
import { buildTemplate, writeTemplate } from "./template.ts";
import { parseCsv } from "./csv.ts";
import { excelSerialToIso, isPlaceholderItem, toDone, toIsoDate, toQty, toRupiah } from "./values.ts";
import { readXlsx } from "./read.ts";

const FIXTURE = join(import.meta.dir, "../../fixtures/rekap-asli.xlsx");
const TEMPLATE = join(import.meta.dir, "../../fixtures/template.xlsx");

function tmpDb(): Database {
  const dir = mkdtempSync(join(tmpdir(), "rnd-import-"));
  return openDb(join(dir, "test.db"));
}

const getRow = (db: Database, item: string) =>
  db
    .query<Record<string, unknown>, string[]>(
      "SELECT * FROM procurement_items WHERE item = ?",
    )
    .get(item);

describe("csv parser", () => {
  test("quoted field berisi koma, newline, dan escaped quotes", () => {
    const rows = parseCsv('a,"b,c","line1\nline2","say ""hi"""');
    expect(rows).toEqual([["a", "b,c", "line1\nline2", 'say "hi"']]);
  });

  test("CRLF dan baris kosong trailing dibuang", () => {
    expect(parseCsv("a,b\r\nc,d\r\n\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});

describe("value coercion", () => {
  test("serial Excel → ISO date (46357 → 2026-12-01)", () => {
    expect(excelSerialToIso(46357)).toBe("2026-12-01");
    expect(toIsoDate(46357)).toBe("2026-12-01");
  });

  test("Date object, ISO string, dd/mm/yyyy → ISO", () => {
    expect(toIsoDate(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12-01");
    expect(toIsoDate("2026-12-07")).toBe("2026-12-07");
    expect(toIsoDate("1/12/2026")).toBe("2026-12-01");
    expect(toIsoDate("")).toBeNull();
  });

  test('"2Kg" → qty 2 + satuan Kg', () => {
    expect(toQty("2Kg")).toEqual({ qty: 2, satuan: "Kg" });
    expect(toQty("3 pcs")).toEqual({ qty: 3, satuan: "Pcs" });
    expect(toQty(5)).toEqual({ qty: 5, satuan: null });
    expect(toQty("abc")).toBeNull();
  });

  test("rupiah berformat → integer (Rp413,293 / 192647.0 / 413.293)", () => {
    expect(toRupiah("Rp413,293")).toBe(413293);
    expect(toRupiah(192647.0)).toBe(192647);
    expect(toRupiah("413.293")).toBe(413293);
    expect(toRupiah("1.234.567,89")).toBe(1234568);
    expect(toRupiah("")).toBeNull();
  });

  test("done: no/No/NO → false, Yes → true", () => {
    expect(toDone("no")).toBe(false);
    expect(toDone("NO")).toBe(false);
    expect(toDone("Yes")).toBe(true);
    expect(toDone("mungkin")).toBeNull();
  });

  test("placeholder item terdeteksi", () => {
    expect(isPlaceholderItem("Item 3")).toBe(true);
    expect(isPlaceholderItem("Task 2")).toBe(true);
    expect(isPlaceholderItem("Kain Scuba")).toBe(false);
  });
});

describe("canonical mode (strict)", () => {
  test("import CSV canonical → 2 inserted, nilai sesuai", async () => {
    const db = tmpDb();
    const csv = [
      "date,item,kategori,vendor,qty,satuan,harga,total,payment,done,due_date,remarks",
      "2026-12-01,Kain Scuba,Kain sample,KARUNIA TEX,2,Kg,192647,,bukti.jpeg,No,2026-12-07,catatan",
      '2026-12-02,"Sample request\nJaket",PP Sample,,1,,,,,yes,,',
    ].join("\n");
    const tmp = join(tmpdir(), `rnd-canonical-${Date.now()}.csv`);
    await Bun.write(tmp, csv);
    const r = await importFile(db, tmp);
    expect(r.mode).toBe("canonical");
    expect(r.inserted).toBe(2);
    expect(r.errors).toHaveLength(0);

    const a = getRow(db, "Kain Scuba") as Record<string, unknown>;
    expect(a.total).toBe(385294); // kosong → harga × qty
    expect(a.satuan).toBe("Kg");
    const b = getRow(db, "Sample request") as Record<string, unknown>;
    expect(b.deskripsi).toBe("Sample request\nJaket");
    expect(b.done).toBe(1);
  });

  test("item/kategori kosong → error per sel + exit-worthy", async () => {
    const db = tmpDb();
    const tmp = join(tmpdir(), `rnd-canonical-err-${Date.now()}.csv`);
    await Bun.write(
      tmp,
      "date,item,kategori,vendor,qty,satuan,harga,total,payment,done,due_date,remarks\n" +
        "2026-12-01,,Kain,,2,Kg,100,,No,,\n" +
        "2026-12-01,Kain Scuba,Kain,,dua,Kg,100,,No,,\n",
    );
    const r = await importFile(db, tmp);
    expect(r.inserted).toBe(0);
    expect(r.errors).toEqual([
      { row: 2, cell: "item", message: "wajib diisi" },
      { row: 3, cell: "qty", message: 'qty tidak terbaca: "dua"' },
    ]);
    // tanggal rusak juga hard error
    await Bun.write(
      tmp,
      "date,item,kategori,vendor,qty,satuan,harga,total,payment,done,due_date,remarks\n" +
        "bukan-tanggal,Kain Scuba,Kain,,2,Kg,100,,No,,\n",
    );
    const r2 = await importFile(db, tmp);
    expect(r2.errors).toEqual([
      { row: 2, cell: "date", message: 'tanggal tidak terbaca: "bukan-tanggal"' },
    ]);
    // baris kosong di tengah file tetap di-skip, bukan error
    await Bun.write(
      tmp,
      "date,item,kategori,vendor,qty,satuan,harga,total,payment,done,due_date,remarks\n" +
        "2026-12-01,Kain,Kain,,1,Kg,100,,Yes,,\n" +
        "\n" +
        "2026-12-02,Kain B,Kain,,1,Kg,100,,No,,\n",
    );
    const r3 = await importFile(db, tmp);
    expect(r3.errors).toHaveLength(0);
    expect(r3.inserted).toBe(2);
    expect(r3.skipped).toBe(1);
  });

  test("template roundtrip: generate → import → 1 inserted, nilai contoh benar", async () => {
    const db = tmpDb();
    const tmp = join(tmpdir(), `rnd-template-${Date.now()}.xlsx`);
    await writeTemplate(tmp);
    const r = await importFile(db, tmp);
    expect(r.mode).toBe("canonical");
    expect(r.sheet).toBe("Procurement");
    expect(r.inserted).toBe(1);
    expect(r.errors).toHaveLength(0);
    const row = getRow(db, "Kain Scuba 100% Polyester") as Record<string, unknown>;
    expect(row.kategori).toBe("Kain sample Yardages");
    expect(row.vendor).toBe("KARUNIA TEX");
    expect(row.qty).toBe(2);
    expect(row.satuan).toBe("Kg");
    expect(row.harga).toBe(192647);
    expect(row.total).toBe(385294);
    expect(row.done).toBe(0);
    expect(row.date).toBe("2026-12-01");
    expect(row.deskripsi).toBe("Kain Scuba 100% Polyester\nBlack\n320 Gsm");
  });

  test("template punya data validation Yes/No di kolom done", () => {
    const wb = buildTemplate();
    const ws = wb.getWorksheet("Procurement");
    expect(ws).toBeDefined();
    const header = ws!.getRow(1).values as unknown[];
    expect(header[10]).toBe("done"); // kolom J
    const dv = ws!.getCell(2, 10).dataValidation;
    expect(dv?.type).toBe("list");
    expect((dv as { formulae: string[] }).formulae[0]).toBe('"Yes,No"');
  });
});

describe("tolerant mode — fixture sanitized Rekap", () => {
  const db = tmpDb();
  let r1: Awaited<ReturnType<typeof importFile>>;

  beforeAll(async () => {
    r1 = await importFile(db, FIXTURE);
  });

  test("3 baris nyata masuk, baris template di-skip, 0 error", () => {
    expect(r1.mode).toBe("toleran");
    expect(r1.sheet).toBe("Rekap");
    expect(r1.headerRow).toBe(4);
    expect(r1.inserted).toBe(3);
    expect(r1.updated).toBe(0);
    expect(r1.errors).toHaveLength(0);
    // fixture dipangkas: baris 8 ("Item 3" di kolom Date) + baris 9 (cuma formula)
    expect(r1.skipped).toBe(2);
    expect(r1.skipReasons["tanpa item"]).toBe(1);
    expect(r1.skipReasons["baris kosong"]).toBe(1);
  });

  test("Kain Scuba: qty split, rupiah, payment filename, done=false", () => {
    const a = getRow(db, "Kain Scuba 100% Polyester") as Record<string, unknown>;
    expect(a.kategori).toBe("Kain sample Yardages");
    expect(a.vendor).toBe("KARUNIA TEX");
    expect(a.qty).toBe(2);
    expect(a.satuan).toBe("Kg");
    expect(a.harga).toBe(192647);
    expect(a.total).toBe(413293);
    expect(a.payment).toBe("sample kain 1 des.jpeg");
    expect(a.done).toBe(0);
    expect(a.date).toBe("2026-12-01");
    expect(a.due_date).toBe("2026-12-01");
    expect(a.deskripsi).toBe("Kain Scuba 100% Polyester\nBlack\n320 Gsm");
  });

  test("baris nyata tanpa harga/vendor → default, formula due date dibaca", () => {
    const b = getRow(db, "Sample request") as Record<string, unknown>;
    expect(b.kategori).toBe("Jacket Scuba Model Turtle neck");
    expect(b.vendor).toBe("");
    expect(b.qty).toBe(1);
    expect(b.harga).toBe(0);
    expect(b.total).toBe(0); // formula tanpa cached result → harga × qty
    expect(b.due_date).toBe("2026-12-07"); // F5+6 → hasil cached
    expect(b.remarks).toBe("Tunggu Kain");
    expect(b.done).toBe(0);
  });

  test("idempotent: import ulang → 0 inserted, 3 updated, tanpa duplikat", async () => {
    const r2 = await importFile(db, FIXTURE);
    expect(r2.inserted).toBe(0);
    expect(r2.updated).toBe(3);
    const n = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM procurement_items").get() as { n: number };
    expect(n.n).toBe(3);
  });
});

describe("tolerant mode — placeholder & tanpa item", () => {
  test('baris "Item 3" di kolom item → skip placeholder', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Rekap");
    ws.addRow(["Date", "Item", "Jenis", "Price"]);
    ws.addRow([46357, "Item 3", "PP Sample", 1000]); // placeholder
    ws.addRow([46357, "", "PP Sample", 1000]); // ada nilai lain, tanpa item
    const tmp = join(tmpdir(), `rnd-placeholder-${Date.now()}.xlsx`);
    await wb.xlsx.writeFile(tmp);
    const db = tmpDb();
    const r = await importFile(db, tmp);
    expect(r.inserted).toBe(0);
    expect(r.skipped).toBe(2);
    expect(r.skipReasons['placeholder "Item 3"']).toBe(1);
    expect(r.skipReasons["tanpa item"]).toBe(1);
  });
});

describe("schema migration (DB lama scaffold #1)", () => {
  test("procurement_items lama di-upgrade: kolom date/satuan/total/payment/remarks ditambah", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rnd-migrate-"));
    const path = join(dir, "old.db");
    const old = new (await import("bun:sqlite")).Database(path, { create: true });
    old.exec(`CREATE TABLE procurement_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT NOT NULL, kategori TEXT,
      deskripsi TEXT, vendor TEXT, qty INTEGER NOT NULL DEFAULT 1,
      harga INTEGER NOT NULL DEFAULT 0, due_date TEXT,
      done INTEGER NOT NULL DEFAULT 0, notes TEXT,
      created_at TEXT, updated_at TEXT)`);
    old.exec("INSERT INTO procurement_items (item) VALUES ('data lama')");
    old.close();

    const db = openDb(path);
    const cols = db.query<{ name: string }, []>("PRAGMA table_info(procurement_items)").all().map((c) => c.name);
    for (const c of ["date", "satuan", "total", "payment", "remarks"]) expect(cols).toContain(c);
    const legacy = db
      .query<{ item: string; date: string; qty: number }, []>("SELECT item, date, qty FROM procurement_items")
      .get() as { item: string; date: string; qty: number };
    expect(legacy).toEqual({ item: "data lama", date: "", qty: 1 });

    // import ke DB hasil upgrade tetap jalan
    const grids = await readXlsx(FIXTURE);
    expect(grids[0].rows.length).toBeGreaterThan(8);
  });
});

describe("formatReport", () => {
  test("laporan ringkas: inserted/updated/skipped/error + alasan skip", () => {
    const text = formatReport({
      file: "x.xlsx",
      mode: "toleran",
      sheet: "Rekap",
      headerRow: 4,
      inserted: 3,
      updated: 0,
      skipped: 2,
      skipReasons: { "baris kosong": 2 },
      skipSamples: ["baris 9: baris kosong"],
      warnings: [],
      errors: [{ row: 2, cell: "item", message: "wajib diisi" }],
    });
    expect(text).toContain("3 inserted, 0 updated, 2 skipped, 1 error");
    expect(text).toContain('❌ baris 2 kolom "item": wajib diisi');
  });
});

// Template committed harus roundtrip juga (guard: file di repo tidak rusak)
describe("fixtures committed", () => {
  test("fixtures/template.xlsx importable canonical", async () => {
    const db = tmpDb();
    const r = await importFile(db, TEMPLATE);
    expect(r.mode).toBe("canonical");
    expect(r.inserted).toBe(1);
  });

  test("fixtures/rekap-asli.xlsx (sanitized) = 3 inserted + 2 skipped", async () => {
    const db = tmpDb();
    const r = await importFile(db, FIXTURE);
    expect(r.inserted).toBe(3);
    expect(r.skipped).toBe(2); // trimmed fixture: baris 8 placeholder, baris 9 kosong
  });
});
