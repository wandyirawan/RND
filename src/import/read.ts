/**
 * Membaca sumber import (.xlsx via exceljs, .csv via parser sendiri) menjadi
 * grid generik: daftar sheet, tiap sheet daftar baris berisi nilai sel
 * yang sudah dinormalisasi (hyperlink → teks, formula → hasil cached,
 * richText → teks gabungan, Date tetap Date).
 */
import ExcelJS from "exceljs";
import { parseCsv } from "./csv.ts";

export type Grid = { name: string; rows: unknown[][] };

function normCell(v: ExcelJS.CellValue): unknown {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown> & { richText?: unknown[]; result?: unknown; text?: unknown; hyperlink?: unknown; error?: unknown; formula?: unknown };
    if (Array.isArray(o.richText)) {
      return o.richText.map((t) => (typeof t === "object" && t && "text" in t ? String((t as { text: unknown }).text) : String(t))).join("");
    }
    if ("result" in o) return normCell(o.result as ExcelJS.CellValue); // formula + cached result
    if ("formula" in o) return null; // formula tanpa cached result
    if ("error" in o) return null; // #REF!, #DIV/0!, dst.
    if ("text" in o) {
      // hyperlink: pakai teks tampilan (nama file bukti), bukan URL-nya
      return o.text == null ? (o.hyperlink == null ? null : String(o.hyperlink)) : String(o.text);
    }
    return null;
  }
  return v;
}

export async function readXlsx(path: string): Promise<Grid[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  return wb.worksheets.map((ws) => {
    const rows: unknown[][] = [];
    for (let r = 1; r <= ws.rowCount; r++) {
      const cells: unknown[] = [];
      ws.getRow(r).eachCell({ includeEmpty: false }, (cell, col) => {
        cells[col - 1] = normCell(cell.value);
      });
      rows.push(cells);
    }
    return { name: ws.name, rows };
  });
}

export async function readCsv(path: string): Promise<Grid[]> {
  return [{ name: "CSV", rows: parseCsv(await Bun.file(path).text()) }];
}
