// Phase 460: finding the headings and the sheet, and reading what people write in the cells.
import { describe, expect, it } from "vitest";
import { matchCustomer } from "@/lib/customers/match";
import { xlsx } from "@/lib/xlsx";
import { nextVisit, readBilling, readKind, readVisits, termlessName } from "./contracts";
import { readAmount, readDay, readImportTable } from "./table";

const COLUMNS = { customer: ["customer"], no: ["contractno"], start: ["startdate", "amcstartdate"], kind: ["typeofamcs", "type"] } as const;
const read = (source: string | Uint8Array, max = 100) => readImportTable<keyof typeof COLUMNS>(source, COLUMNS, [["no"], ["start"]], { no: "Contract No", start: "Start date" }, max);

describe("a spreadsheet as people keep it", () => {
  it("finds the headings below a title, by any of their names, and says what it did not read", () => {
    const t = read("Contracts 2027,,\n\nS.No.,Contract No,AMC Start Date,Type of Amc's,Billed so far\n1,101_2,01-04-2027,CAMC,5000\n,,,,\n2,102,2027-05-01,,");
    expect(t.rows.map((r) => r.cells)).toEqual([
      { customer: "", no: "101_2", start: "01-04-2027", kind: "CAMC" },
      { customer: "", no: "102", start: "2027-05-01", kind: "" },
    ]);
    expect([t.sheet, t.unread, t.has.has("customer")]).toEqual([null, ["S.No.", "Billed so far"], false]);
  });

  it("reads the sheet that fits best, and of two alike the longer one", () => {
    const head = ["Contract No", "Start date"];
    const book = xlsx([
      { name: "Notes", headers: ["To do"], rows: [["call"]] },
      { name: "Pune only", headers: head, rows: [["1", "2027-04-01"]] },
      { name: "All", headers: head, rows: [["1", "2027-04-01"], ["2", "2027-04-01"]] },
    ]);
    const t = read(book);
    expect([t.sheet, t.rows.length, t.rows[1].line]).toEqual(["All", 2, 3]);
  });

  it("does not take a sheet of something else for one heading it shares", () => {
    const one = { customer: ["client"], site: ["site"] } as const;
    const invoices = { name: "Invoices", headers: ["Client", "Invoice No"], rows: [["Example Traders", "7"]] };
    const parse = (b: Uint8Array) => readImportTable<keyof typeof one>(b, one, [["customer"]], { customer: "Customer" }, 10);
    expect(() => parse(xlsx([invoices, { name: "Notes", headers: ["To do"], rows: [["call"]] }]))).toThrow(/No sheet of the workbook has the columns needed: "Customer"/);
    expect(parse(xlsx([invoices])).rows).toHaveLength(1);
  });

  it("asks what Customer Name means rather than guess, and names the columns it misses", () => {
    expect(() => read("Contract No,Start date,Customer Name\n1,2027-04-01,Priya Nair")).toThrow(/two ways/);
    expect(() => read("Contract No,Site\n1,Pune")).toThrow(/"Contract No", "Start date"/);
    expect(() => read("Contract No,Start date\n1,2027-04-01\n2,2027-04-01", 1)).toThrow(/more than 1 rows/);
  });

  it("reads a CSV that Excel on Windows wrote", () => {
    const bytes = new Uint8Array([...new TextEncoder().encode("Contract No,Start date,Customer\n1,2027-04-01,Caf"), 0xe9]);
    expect(read(bytes).rows[0].cells.customer).toBe("Café");
  });
});

describe("days, amounts and words", () => {
  it("reads a day with the day first, and refuses what is not one", () => {
    expect(["2027-04-01", "01/04/2027", "1-4-2027", "1 Apr 2027", "01-Apr-27", "2027-04-01 00:00", "31st March 2027"].map((v) => readDay(v)?.toISOString().slice(0, 10))).toEqual([...Array(6).fill("2027-04-01"), "2027-03-31"]);
    expect(["31-02-2027", "04-2027", "soon", "13/13/2027", "1 Foo 2027", ""].map(readDay)).toEqual(Array(6).fill(null));
  });
  it("reads an amount as it is written in India", () => {
    expect(["1,25,000.50", "Rs. 125000", "₹ 1,000/-", "12"].map(readAmount)).toEqual([125000.5, 125000, 1000, 12]);
    expect(["-5", "ten", "1.2.3", ""].map(readAmount)).toEqual([null, null, null, null]);
  });
  it("knows the kinds of contract, the billing and the visits", () => {
    expect(["AMC", "NCAMC", "Non-Comprehensive", "CAMC", "cmc", "MANPOWER", "O&M", "Warranty", "OFC Rental", "MANPOWER + NCAMC"].map(readKind)).toEqual(["AMC", "AMC", "AMC", "CMC", "CMC", "OM", "OM", "WARRANTY", "OTHER", null]);
    expect([readBilling("Monthly (After)"), readBilling("Quarterly (Advanced)"), readBilling("Half Yearly (Advanced)"), readBilling("Annual (Advance)"), readBilling("whenever")]).toEqual([
      { billing: "MONTHLY", timing: "ARREARS", note: "" },
      { billing: "QUARTERLY", timing: "ADVANCE", note: "" },
      { billing: "HALF_YEARLY", timing: "ADVANCE", note: "" },
      { billing: "YEARLY", timing: "ADVANCE", note: "" },
      null,
    ]);
    expect(readBilling("Bi Monthly (After)")).toEqual({ billing: null, timing: "ARREARS", note: "Billed every two months." });
    expect(["Quaterly PM", "Quarterly", "Monthly PM", "Monthly Work Reports", "No reports", "4", "often"].map(readVisits)).toEqual(["QUARTERLY", "QUARTERLY", "MONTHLY", "", "", "QUARTERLY", null]);
  });
  it("takes the words of one term out of a contract's name, and nothing else", () => {
    expect(["Example Pune CCTV (Old)", "Example Pune CCTV (6 Months)", "Example Pune CCTV (2nd Year)", "Example Pune CCTV - Extension", "EXAMPLE  Pune-CCTV"].map(termlessName)).toEqual(Array(5).fill("example pune cctv"));
    expect(termlessName("Example (Phase 2)")).toBe("example phase 2");
  });
  it("plans the next visit in the middle of a cycle, never before today", () => {
    const d = (s: string) => new Date(`${s}T00:00:00Z`);
    const next = (now: string, end = "2027-03-31") => nextVisit(d("2026-04-01"), d(end), "QUARTERLY", d(now))?.toISOString().slice(0, 10) ?? null;
    expect([next("2026-01-01"), next("2026-12-26"), next("2027-02-20"), next("2026-12-26", "2027-01-31")]).toEqual(["2026-05-16", "2027-02-15", null, null]);
  });
});

describe("one customer written in different ways", () => {
  const list = [{ name: "Example Traders Private Limited", code: "EXT" }, { name: "Sample Electronics Limited (SEL)" }, { name: "Example (Hotels)" }, { name: "Example (Foods) Ltd" }];
  const found = (w: string) => {
    const m = matchCustomer(list, w);
    return m && ("found" in m ? m.found.name : m.unclear.map((c) => c.name));
  };
  it("sees through Ltd, signs, capitals, the short name and a name in brackets", () => {
    for (const w of ["EXAMPLE TRADERS PVT. LTD.", "M/s Example Traders", "Example  Traders", "ext"]) expect(found(w)).toBe(list[0].name);
    for (const w of ["SEL", "Sample Electronics", "Sample Electronics Ltd (SEL)"]) expect(found(w)).toBe(list[1].name);
  });
  it("keeps two companies apart and does not choose between them", () => {
    expect(found("Example (Hotels) Ltd")).toBe("Example (Hotels)");
    expect(found("Example (Mines)")).toBeNull();
    expect(found("Example")).toEqual(["Example (Hotels)", "Example (Foods) Ltd"]);
    expect(found("Example Traders Exports")).toBeNull();
  });
});
