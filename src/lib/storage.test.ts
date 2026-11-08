import { describe, expect, it } from "vitest";
import { validateFiles } from "./storage";

const file = (name: string) => new File(["x"], name);

describe("validateFiles (Phase 161, SEC-12)", () => {
  it("refuses programs, scripts, web pages and disk images, however the name is cased", () => {
    for (const name of ["setup.exe", "run.PS1", "page.html", "page.HTM", "saved.mhtml", "disk.iso", "tweak.reg", "link.url", "app.msix", "report.pdf.exe"]) expect(validateFiles([file(name)]), name).toMatch(/not allowed/);
  });

  it("keeps the usual files", () => {
    for (const name of ["photo.png", "log.txt", "report.pdf", "sheet.xlsx", "macros.xlsm", "diagram.svg", "archive.zip"]) expect(validateFiles([file(name)]), name).toBeNull();
  });
});
