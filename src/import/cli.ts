/**
 * CLI import & template:
 *   bun run import <file.csv|file.xlsx>
 *   bun run template [output.xlsx]   (default fixtures/template.xlsx)
 */
import { getDb } from "../db.ts";
import { formatReport, importFile } from "./importer.ts";
import { writeTemplate } from "./template.ts";

const [, , cmd, ...args] = process.argv;

if (cmd === "template") {
  const out = args[0] ?? "fixtures/template.xlsx";
  const dir = out.replace(/\/[^/]*$/, "");
  if (dir !== out) await Bun.$`mkdir -p ${dir}`.quiet();
  await writeTemplate(out);
  console.log(`📄 Template canonical ditulis ke ${out}`);
} else if (cmd === "import") {
  const file = args[0];
  if (!file) {
    console.error("Pemakaian: bun run import <file.csv|file.xlsx>");
    process.exit(2);
  }
  try {
    const report = await importFile(getDb(), file);
    console.log(formatReport(report));
    process.exit(report.errors.length > 0 ? 1 : 0);
  } catch (e) {
    console.error(`❌ ${(e as Error).message}`);
    process.exit(1);
  }
} else {
  console.error("Pemakaian: bun run import <file> | bun run template [out.xlsx]");
  process.exit(2);
}
