// A minimal XLSX writer for data exports: one worksheet per table, a bold header row, numbers as
// numbers and everything else as text (dates in ISO form). Built on the ZIP writer. Pure.
import { zip } from "./zip";

/** Phase 512, for a sheet people fill in: a column's width, whether its cells are Text (Excel changes nothing typed there), and the cells it offers as a list. */
export type SheetColumn = { width?: number; text?: boolean; list?: { sheet: string; column: number; rows: number; say: string } };
export type Sheet = { name: string; headers: string[]; rows: (string | number | Date | null)[][]; columns?: SheetColumn[]; /** How many lines are there to be filled in. */ lines?: number };

const xml = (s: string) =>
  s
    // Characters XML 1.0 does not allow are dropped.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** "A", "B" … "Z", "AA" … for a 0-based column. */
export function columnName(i: number) {
  let n = i + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Sheet names: at most 31 characters, none of []:*?/\, unique. */
function sheetNames(names: string[]) {
  const used = new Set<string>();
  return names.map((n) => {
    const base = n.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  });
}

function cell(ref: string, v: string | number | Date | null, style = 0) {
  if (v === null || v === "") return "";
  const s = style ? ` s="${style}"` : "";
  if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
  const text = v instanceof Date ? v.toISOString() : String(v);
  return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
}

const TEXT_STYLE = 2;
/** The columns' widths and format: also for the cells nobody has filled in yet. */
const columnsOf = (columns: SheetColumn[] | undefined) =>
  columns?.length ? `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 14}" customWidth="1"${c.text ? ` style="${TEXT_STYLE}"` : ""}/>`).join("")}</cols>` : "";
/** The lists of the columns that have one: a cell takes nothing that is not on it. */
function listsOf(sheet: Sheet) {
  const lists = (sheet.columns ?? []).flatMap((c, i) => {
    if (!c.list?.rows) return [];
    const [at, from] = [columnName(i), columnName(c.list.column)];
    const cells = `'${c.list.sheet.replace(/'/g, "''")}'!$${from}$2:$${from}$${c.list.rows + 1}`;
    return [`<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="${xml(sheet.headers[i])}" error="${xml(c.list.say)}" sqref="${at}2:${at}${(sheet.lines ?? 1000) + 1}"><formula1>${xml(cells)}</formula1></dataValidation>`];
  });
  return lists.length ? `<dataValidations count="${lists.length}">${lists.join("")}</dataValidations>` : "";
}

function worksheet(sheet: Sheet) {
  const rows = [sheet.headers, ...sheet.rows].map((row, r) => {
    const cells = row.map((v, c) => cell(`${columnName(c)}${r + 1}`, v, r === 0 ? 1 : sheet.columns?.[c]?.text ? TEXT_STYLE : 0)).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${columnsOf(sheet.columns)}<sheetData>${rows.join("")}</sheetData>${listsOf(sheet)}</worksheet>`;
}

export function xlsx(sheets: Sheet[], when = new Date()): Uint8Array {
  const names = sheetNames(sheets.map((s) => s.name));
  const ns = "http://schemas.openxmlformats.org";
  return zip(
    [
      {
        name: "[Content_Types].xml",
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names
          .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
          .join("")}</Types>`,
      },
      {
        name: "_rels/.rels",
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      },
      {
        name: "xl/workbook.xml",
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${names
          .map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join("")}</sheets></workbook>`,
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships">${names
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join("")}<Relationship Id="rId${names.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      },
      {
        name: "xl/styles.xml",
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
      },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: worksheet(s) })),
    ],
    when,
  );
}
