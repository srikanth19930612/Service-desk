import { describe, expect, it } from "vitest";
import { storedName, validateFiles } from "./storage";

const file = (name: string) => new File(["x"], name);

describe("validateFiles (Phase 161, SEC-12)", () => {
  it("refuses programs, scripts, web pages and disk images, however the name is cased", () => {
    for (const name of ["setup.exe", "run.PS1", "page.html", "page.HTM", "saved.mhtml", "disk.iso", "tweak.reg", "link.url", "app.msix", "report.pdf.exe"]) expect(validateFiles([file(name)]), name).toMatch(/not allowed/);
  });

  it("keeps the usual files", () => {
    for (const name of ["photo.png", "log.txt", "report.pdf", "sheet.xlsx", "macros.xlsm", "archive.zip", "notes.txt.", "v1.2 final.docx"]) expect(validateFiles([file(name)]), name).toBeNull();
  });
});

describe("SEC-25: the type is judged on the name the file is kept under", () => {
  it("refuses a blocked type hidden behind trailing dots or spaces", () => {
    for (const name of ["a.exe.", "a.exe ", "a.exe. .", "a.BAT...", "page.html  "]) expect(validateFiles([file(name)]), name).toMatch(/not allowed/);
  });

  it("refuses a blocked type that a cut at 150 characters would bring to the end", () => {
    const name = `${"a".repeat(146)}.exe.txt`;
    expect(storedName(name)).toBe(`${"a".repeat(146)}.exe`);
    expect(validateFiles([file(name)])).toMatch(/not allowed/);
  });

  it("refuses a name that is only a blocked extension", () => {
    expect(validateFiles([file(".bat")])).toMatch(/not allowed/);
  });

  it("refuses SVG, XML and XHTML files, which run script when opened from disk", () => {
    for (const name of ["diagram.svg", "diagram.SVGZ", "data.xml", "style.xsl", "page.xht"]) expect(validateFiles([file(name)]), name).toMatch(/not allowed/);
  });

  it("keeps and serves the name without trailing dots or spaces", () => {
    expect(storedName("report.pdf. . ")).toBe("report.pdf");
    expect(storedName("...")).toBe("file");
    expect(storedName("C:\\Users\\me\\..\\a<b>.txt")).toMatch(/a_b_\.txt$/);
  });
});
