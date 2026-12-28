// Phase 460: reads an Excel workbook (.xlsx) for the import wizard, the other way round from
// ./xlsx. Every cell comes back as text the way a CSV would hold it: a date as 2027-04-01, a number
// as digits. An uploaded file is not trusted: each part has a size it may unpack to, only the parts
// needed are unpacked, and htmlparser2 knows no document types, so a file cannot define entities.
import { inflateRawSync } from "node:zlib";
import { Parser } from "htmlparser2";

export class XlsxError extends Error {}

/** `typed`: the cells of a row that Excel holds as a number or a date, by column; only when asked for. */
export type SheetText = { name: string; hidden: boolean; rows: { line: number; cells: string[]; typed?: Record<number, "number" | "date"> }[] };

/** The most one part, and one workbook, may unpack to. */
const MAX_PART = 40 * 1024 * 1024;
const MAX_TOTAL = 80 * 1024 * 1024;
/** Cells to the right of this are not read. */
const MAX_COLUMNS = 200;

const BROKEN = "This is not an Excel workbook the desk can read. Save it as .xlsx and try again.";

/** Whether the bytes begin as a ZIP does (every .xlsx is one). */
export const looksLikeZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
/** Whether the bytes begin as an old .xls, or an .xlsx locked with a password, does. */
export const looksLikeOldExcel = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/** The parts of a ZIP by name, unpacked when asked for. */
function unzip(bytes: Uint8Array): (name: string) => string | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= 0 && i >= b.length - 65_557; i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new XlsxError(BROKEN);
  const parts = new Map<string, { at: number; size: number; method: number; locked: boolean }>();
  let total = 0;
  try {
    const count = b.readUInt16LE(end + 10);
    let at = b.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
      if (b.readUInt32LE(at) !== 0x02014b50) throw new XlsxError(BROKEN);
      const nameLength = b.readUInt16LE(at + 28);
      const name = b.toString("utf8", at + 46, at + 46 + nameLength).replace(/^\/+/, "");
      parts.set(name.toLowerCase(), { at: b.readUInt32LE(at + 42), size: b.readUInt32LE(at + 20), method: b.readUInt16LE(at + 10), locked: (b.readUInt16LE(at + 8) & 1) === 1 });
      at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    }
  } catch (err) {
    if (err instanceof XlsxError) throw err;
    throw new XlsxError(BROKEN);
  }
  return (name) => {
    const p = parts.get(name.toLowerCase());
    if (!p) return null;
    if (p.locked) throw new XlsxError("The workbook is locked with a password. Save a copy without one and try again.");
    let out: Buffer;
    try {
      if (b.readUInt32LE(p.at) !== 0x04034b50) throw new XlsxError(BROKEN);
      const from = p.at + 30 + b.readUInt16LE(p.at + 26) + b.readUInt16LE(p.at + 28);
      const packed = b.subarray(from, from + p.size);
      if (p.method === 0) out = packed;
      else if (p.method === 8) out = inflateRawSync(packed, { maxOutputLength: MAX_PART });
      else throw new XlsxError(BROKEN);
    } catch (err) {
      if (err instanceof XlsxError) throw err;
      if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new XlsxError("The workbook is too large when unpacked. Keep only the sheet to import and try again.");
      throw new XlsxError(BROKEN);
    }
    total += out.length;
    if (out.length > MAX_PART || total > MAX_TOTAL) throw new XlsxError("The workbook is too large when unpacked. Keep only the sheet to import and try again.");
    return out.toString("utf8");
  };
}

type Attributes = Record<string, string>;
/** Walks an XML part. Names come without their prefix: some programs write <x:row>. */
function walk(xml: string, on: { open?: (name: string, a: Attributes) => void; text?: (t: string) => void; close?: (name: string) => void }) {
  const local = (n: string) => n.slice(n.indexOf(":") + 1);
  const parser = new Parser({ onopentag: (n, a) => on.open?.(local(n), a), ontext: (t) => on.text?.(t), onclosetag: (n) => on.close?.(local(n)) }, { xmlMode: true, decodeEntities: true });
  parser.write(xml);
  parser.end();
}

/** Excel writes characters XML cannot hold as _x000D_. */
const unescape = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** The texts the cells point to by number. */
function sharedTexts(xml: string | null): string[] {
  const out: string[] = [];
  if (!xml) return out;
  let text = "";
  let inText = false;
  let phonetic = 0;
  walk(xml, {
    open: (n) => {
      if (n === "si") text = "";
      else if (n === "rPh") phonetic++;
      else if (n === "t") inText = phonetic === 0;
    },
    text: (t) => {
      if (inText) text += t;
    },
    close: (n) => {
      if (n === "t") inText = false;
      else if (n === "rPh") phonetic--;
      else if (n === "si") out.push(unescape(text));
    },
  });
  return out;
}

type Format = "date" | "number" | { zeros: number };
/** What a number format makes of a number: a date, a number, or a number padded with zeros (001). */
export function formatOf(id: number, code: string | undefined): Format {
  if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return "date";
  if (!code) return "number";
  // Text in quotes, escaped characters, colours and the padding marks say nothing about the kind.
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, "").split(";")[0].trim();
  if (/^0{2,20}$/.test(bare)) return { zeros: bare.length };
  if (/general/i.test(bare)) return "number";
  return /[dmyhs]/i.test(bare) ? "date" : "number";
}

/** The kind of each cell style, in the order the cells name them. */
function styleFormats(xml: string | null): Format[] {
  const codes = new Map<number, string>();
  const out: Format[] = [];
  if (!xml) return out;
  let inCells = false;
  walk(xml, {
    open: (n, a) => {
      if (n === "numFmt") codes.set(Number(a.numFmtId), a.formatCode ?? "");
      else if (n === "cellXfs") inCells = true;
      else if (n === "xf" && inCells) out.push(formatOf(Number(a.numFmtId ?? 0), codes.get(Number(a.numFmtId ?? 0))));
    },
    close: (n) => {
      if (n === "cellXfs") inCells = false;
    },
  });
  return out;
}

/** A day number of Excel as text: 2027-04-01, with the time when it has one; a time alone as 09:30. */
export function serialText(serial: number, from1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return null;
  // Excel counts a 29 February 1900 that never was.
  const days = from1904 ? serial + 1462 : serial < 60 ? serial + 1 : serial;
  const at = new Date(Date.UTC(1899, 11, 30) + Math.round(days * 86_400) * 1000);
  const iso = at.toISOString();
  const time = iso.slice(11, 16);
  if (serial < 1 && !from1904) return time;
  return time === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}

function numberText(raw: string, format: Format, from1904: boolean): string {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return raw.trim();
  if (format === "date") return serialText(n, from1904) ?? raw.trim();
  // 1234.5000000000001 is what a sum leaves behind; Excel itself shows 15 digits.
  const text = String(Number(n.toPrecision(15)));
  return typeof format === "object" && /^\d+$/.test(text) ? text.padStart(format.zeros, "0") : text;
}

/** "BC12" as column 54. */
function columnOf(ref: string | undefined): number | null {
  const m = /^([A-Z]{1,3})\d+$/i.exec(ref ?? "");
  if (!m) return null;
  let n = 0;
  for (const c of m[1].toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(xml: string, texts: string[], formats: Format[], from1904: boolean, maxRows: number, asTyped: boolean): SheetText["rows"] {
  const rows: SheetText["rows"] = [];
  let line = 0;
  let cells: string[] = [];
  let typed: Record<number, "number" | "date"> = {};
  let column = -1;
  let type = "n";
  let style = 0;
  let value = "";
  let reading = false;
  walk(xml, {
    open: (n, a) => {
      if (n === "row") {
        line = Number(a.r) || line + 1;
        cells = [];
        typed = {};
        column = -1;
      } else if (n === "c") {
        column = columnOf(a.r) ?? column + 1;
        type = a.t ?? "n";
        style = Number(a.s ?? 0);
        value = "";
      } else if (n === "v" || (n === "t" && type === "inlineStr")) reading = true;
    },
    text: (t) => {
      if (reading) value += t;
    },
    close: (n) => {
      if (n === "v" || n === "t") reading = false;
      else if (n === "c" && column < MAX_COLUMNS) {
        const text =
          type === "s" ? (texts[Number(value)] ?? "") : type === "n" ? numberText(value, formats[style] ?? "number", from1904) : type === "b" ? (value === "1" ? "yes" : "no") : type === "e" ? "" : type === "d" ? value.replace("T", " ").slice(0, 16) : unescape(value);
        if (text.trim()) {
          cells[column] = asTyped ? text : text.trim();
          if (asTyped && type === "n") typed[column] = formats[style] === "date" ? "date" : "number";
        }
      } else if (n === "row" && cells.some(Boolean)) {
        rows.push({ line, cells: Array.from(cells, (c) => c ?? ""), ...(asTyped ? { typed } : {}) });
        if (rows.length > maxRows) throw new XlsxError(`A sheet has more than ${maxRows} rows. Split it and import the parts.`);
      }
    },
  });
  return rows;
}

/**
 * The sheets of a workbook with their filled rows as text. Hidden sheets are named, not read.
 * `asTyped` (Phase 512, for passwords): spaces at the ends of a cell stay, and each row says which
 * cells Excel holds as a number or a date, for there what was typed may be lost.
 */
export function readXlsx(bytes: Uint8Array, maxRows = 5000, asTyped = false): SheetText[] {
  if (looksLikeOldExcel(bytes)) throw new XlsxError("This is an old .xls file, or a workbook locked with a password. Save it as .xlsx without a password and try again.");
  if (!looksLikeZip(bytes)) throw new XlsxError(BROKEN);
  const part = unzip(bytes);
  const workbook = part("xl/workbook.xml");
  if (!workbook) throw new XlsxError(BROKEN);
  const listed: { name: string; hidden: boolean; rel: string }[] = [];
  let from1904 = false;
  walk(workbook, {
    open: (n, a) => {
      if (n === "sheet") listed.push({ name: a.name ?? "", hidden: Boolean(a.state && a.state !== "visible"), rel: Object.entries(a).find(([k]) => k === "id" || k.endsWith(":id"))?.[1] ?? "" });
      else if (n === "workbookPr") from1904 = a.date1904 === "1" || a.date1904 === "true";
    },
  });
  const targets = new Map<string, string>();
  walk(part("xl/_rels/workbook.xml.rels") ?? "", {
    open: (n, a) => {
      if (n === "Relationship" && a.Id && a.Target) targets.set(a.Id, a.Target.startsWith("/") ? a.Target.slice(1) : `xl/${a.Target.replace(/^\.\//, "")}`);
    },
  });
  const texts = sharedTexts(part("xl/sharedStrings.xml"));
  const formats = styleFormats(part("xl/styles.xml"));
  return listed.map(({ name, hidden, rel }) => {
    const target = targets.get(rel);
    // A chart sheet has no rows.
    const xml = hidden || !target || !/worksheets\//i.test(target) ? null : part(target);
    return { name, hidden, rows: xml ? sheetRows(xml, texts, formats, from1904, maxRows, asTyped) : [] };
  });
}
