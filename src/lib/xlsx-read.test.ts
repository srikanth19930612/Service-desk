// Phase 460: the reader against workbooks as Excel writes them (packed, shared texts, date styles)
// and as the desk's own writer does, and against files it must refuse.
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { xlsx } from "./xlsx";
import { formatOf, readXlsx, serialText, XlsxError } from "./xlsx-read";

/** A ZIP with packed parts, as Excel writes it (the desk's own writer does not pack). */
function packed(parts: Record<string, string>, flags = 0): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(flags, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(at, 42);
    local.push(head, n, data);
    central.push(dir, n);
    at += head.length + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 8);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...local, cd, end]));
}

const workbook = (sheetData: string, more: Record<string, string> = {}) => ({
  "xl/workbook.xml": `<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="Tracker &amp; more" sheetId="1" r:id="rId7"/><x:sheet name="Old" sheetId="2" state="hidden" r:id="rId8"/></x:sheets></x:workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId7" Target="worksheets/sheet1.xml"/><Relationship Id="rId8" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst><si><t>Contract No</t></si><si><r><t xml:space="preserve">Example </t></r><r><t>Traders &amp; Co</t></r><rPh><t>reading aid</t></rPh></si></sst>`,
  "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yy;@"/><numFmt numFmtId="165" formatCode="000"/><numFmt numFmtId="166" formatCode="&quot;Rs&quot;\\ #,##0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
  "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`,
  ...more,
});

describe("reading a workbook", () => {
  it("gives every cell as text: shared and rich text, dates, padded numbers, amounts and formulas", () => {
    const [sheet, hidden] = readXlsx(
      packed(
        workbook(
          `<row r="3"><c r="A3" t="s"><v>0</v></c><c r="C3" t="s"><v>1</v></c></row>
           <row r="4"/>
           <row r="5"><c r="A5" s="2"><v>1</v></c><c r="B5" s="1"><v>46478</v></c><c r="C5" s="3"><v>1234.5000000000001</v></c><c r="D5" t="str"><f>A1</f><v>101_2</v></c><c r="E5" t="b"><v>1</v></c><c r="F5" t="e"><v>#REF!</v></c><c r="G5" t="inlineStr"><is><t>in_x000A_line</t></is></c><c t="d"><v>2027-04-01T00:00:00Z</v></c></row>`,
        ),
      ),
    );
    expect(sheet.name).toBe("Tracker & more");
    expect(sheet.rows).toEqual([
      { line: 3, cells: ["Contract No", "", "Example Traders & Co"] },
      { line: 5, cells: ["001", "2027-04-01", "1234.5", "101_2", "yes", "", "in\nline", "2027-04-01 00:00"] },
    ]);
    // Named, not read.
    expect(hidden).toEqual({ name: "Old", hidden: true, rows: [] });
  });

  it("reads what the desk itself writes", () => {
    const [s] = readXlsx(xlsx([{ name: "One", headers: ["Site", "Value"], rows: [["Example <Pune>", 12.5], [null, 3]] }]));
    expect(s.rows).toEqual([
      { line: 1, cells: ["Site", "Value"] },
      { line: 2, cells: ["Example <Pune>", "12.5"] },
      { line: 3, cells: ["", "3"] },
    ]);
  });

  it("refuses what is not a workbook, one with a password, and one too long", () => {
    expect(() => readXlsx(new TextEncoder().encode("Contract No,Customer"))).toThrow(XlsxError);
    expect(() => readXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).toThrow(/password/);
    expect(() => readXlsx(packed(workbook(""), 1))).toThrow(/password/);
    expect(() => readXlsx(packed(workbook("")).subarray(0, 300))).toThrow(XlsxError);
    const rows = Array.from({ length: 5 }, (_, i) => `<row r="${i + 1}"><c><v>1</v></c></row>`).join("");
    expect(() => readXlsx(packed(workbook(rows)), 4)).toThrow(/more than 4 rows/);
  });

  it("does not unpack without a limit, nor expand entities a file defines", () => {
    expect(() => readXlsx(packed(workbook("", { "xl/sharedStrings.xml": " ".repeat(41 * 1024 * 1024) })))).toThrow(/too large/);
    const bomb = `<!DOCTYPE sst [<!ENTITY a "boom"><!ENTITY b "&a;&a;">]><sst><si><t>&b;</t></si></sst>`;
    const [s] = readXlsx(packed(workbook(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, { "xl/sharedStrings.xml": bomb })));
    expect(s.rows[0].cells[0]).toBe("&b;");
  });
});

describe("numbers and dates", () => {
  it("knows a date format from a number format", () => {
    expect([formatOf(14, undefined), formatOf(0, undefined), formatOf(164, "[$-409]d\\-mmm\\-yy;@"), formatOf(165, '#,##0.00 "days"'), formatOf(166, "[Red]0.00"), formatOf(167, "General"), formatOf(168, "0000")]).toEqual(["date", "number", "date", "number", "number", "number", { zeros: 4 }]);
  });
  it("turns Excel's day numbers into days and times", () => {
    expect([serialText(46478), serialText(46478.5), serialText(0.375), serialText(1), serialText(61), serialText(0, true), serialText(-1), serialText(9e9)]).toEqual(["2027-04-01", "2027-04-01 12:00", "09:00", "1900-01-01", "1900-03-01", "1904-01-01", null, null]);
  });
});
