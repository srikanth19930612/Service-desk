// Small RFC 4180 CSV reader: quoted fields, doubled quotes, embedded newlines, CRLF, BOM.
// Pure, so it is unit tested directly.

export class CsvError extends Error {}

export function parseCsv(text: string, maxRows = 5000): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    // Skip lines that are completely empty.
    if (!(row.length === 1 && row[0] === "")) {
      rows.push(row);
      if (rows.length > maxRows + 1) throw new CsvError(`The file has more than ${maxRows} rows. Split it and import the parts.`);
    }
    row = [];
  };
  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") {
      quoted = true;
    } else if (c === ",") {
      endField();
    } else if (c === "\r") {
      if (src[i + 1] === "\n") i++;
      endRow();
    } else if (c === "\n") {
      endRow();
    } else {
      field += c;
    }
    i++;
  }
  if (quoted) throw new CsvError("A quoted value is never closed.");
  if (field !== "" || row.length) endRow();
  return rows;
}

/** Rows as objects keyed by normalised header ("Asset tag" -> "assettag"). */
export function csvRecords(text: string, maxRows = 5000) {
  const [header, ...rows] = parseCsv(text, maxRows);
  if (!header) return { headers: [] as string[], records: [] as Record<string, string>[] };
  const headers = header.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ""));
  const records = rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
  return { headers, records };
}
