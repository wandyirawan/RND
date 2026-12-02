/**
 * Parser CSV kecil (RFC 4180-ish): quoted field dengan koma/newline di dalam,
 * escape `""`, newline CRLF/LF/CR. Tanpa dependency.
 */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  let i = 0;

  const pushField = () => {
    row.push(cur);
    cur = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cur += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i++;
      continue;
    }
    if (ch === ",") {
      pushField();
      i++;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i++;
      continue;
    }
    if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      pushRow();
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur !== "" || row.length > 0) pushRow();
  while (rows.length > 0 && rows[rows.length - 1].every((f) => f === "")) rows.pop();
  return rows;
}
