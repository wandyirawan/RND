/**
 * Generator template canonical (.xlsx): sheet `Procurement`, 12 kolom desain,
 * 1 contoh baris, data validation Yes/No di kolom done. Desain: docs/IMPORT.md.
 */
import ExcelJS from "exceljs";

export const CANONICAL_COLUMNS = [
  "date",
  "item",
  "kategori",
  "vendor",
  "qty",
  "satuan",
  "harga",
  "total",
  "payment",
  "done",
  "due_date",
  "remarks",
] as const;

const WIDTHS = [12, 30, 24, 18, 6, 8, 12, 12, 24, 8, 12, 28];

export function buildTemplate(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RND";
  const ws = wb.addWorksheet("Procurement");

  const header = ws.addRow([...CANONICAL_COLUMNS]);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
  header.height = 20;

  // 1 baris contoh (hapus sebelum isi data)
  ws.addRow([
    new Date(Date.UTC(2026, 11, 1)),
    "Kain Scuba 100% Polyester\nBlack\n320 Gsm",
    "Kain sample Yardages",
    "KARUNIA TEX",
    2,
    "Kg",
    192647,
    385294, // harga × qty
    "",
    "No",
    new Date(Date.UTC(2026, 11, 7)),
    "baris contoh — hapus sebelum isi data",
  ]);

  CANONICAL_COLUMNS.forEach((_, i) => {
    ws.getColumn(i + 1).width = WIDTHS[i];
  });
  // Format tanggal Excel untuk date & due_date (kolom A & K), wrap untuk item & remarks
  for (let r = 2; r <= 300; r++) {
    ws.getCell(r, 1).numFmt = "yyyy-mm-dd";
    ws.getCell(r, 11).numFmt = "yyyy-mm-dd";
    ws.getCell(r, 2).alignment = { wrapText: true, vertical: "top" };
    ws.getCell(r, 12).alignment = { wrapText: true, vertical: "top" };
  }
  // Data validation kolom done (J): hanya Yes/No
  for (let r = 2; r <= 300; r++) {
    ws.getCell(r, 10).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Yes,No"'],
      showErrorMessage: true,
      errorStyle: "error",
      error: "Isi Yes atau No.",
      errorTitle: "Nilai salah",
    };
  }
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return wb;
}

export async function writeTemplate(path: string): Promise<void> {
  await buildTemplate().xlsx.writeFile(path);
}
