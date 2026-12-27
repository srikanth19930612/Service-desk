import { describe, expect, it } from "vitest";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { REFUSED_START, refusedForSender, refusedForTechnician } from "@/lib/mail/refused-files";
import { withFilesNote, withNote } from "@/lib/rich-text/mail-html";

const file = (name: string, why = "larger than 10 MB") => ({ name, why });

describe("files of an email that were not kept", () => {
  it("are nobody's business when there are none", () => {
    expect([refusedForSender([]), refusedForTechnician([])]).toEqual(["", ""]);
  });
  it("are named with the reason, to the sender and to the technician", () => {
    expect(refusedForSender([file("plan.zip")])).toBe("We could not take this file from your email: plan.zip (larger than 10 MB). Please send it in another form, or ask us how.");
    expect(refusedForSender([file("plan.zip"), file("setup.exe", "this type of file is not allowed")])).toBe(
      "We could not take these files from your email: plan.zip (larger than 10 MB), setup.exe (this type of file is not allowed). Please send them in another form, or ask us how.",
    );
    expect(refusedForSender([file("a")]).startsWith(REFUSED_START)).toBe(true);
    expect(refusedForTechnician([file("plan.zip"), file("setup.exe", "this type of file is not allowed")])).toBe("Files in the email were not kept:\n- plan.zip: larger than 10 MB\n- setup.exe: this type of file is not allowed");
  });
  it("stay short, whatever the mail carried", () => {
    const many = Array.from({ length: 300 }, (_, i) => file(`${"x".repeat(500)}\r\n${i}`));
    expect(refusedForSender(many)).toContain(" and 290 more. Please");
    expect(refusedForSender(many).length).toBeLessThan(1500);
    expect(refusedForSender(many)).not.toMatch(/[\r\n]/);
  });
});

describe("the desk's own mails to technicians and approvers", () => {
  const html = renderEmailHtml("Approve <this>", ["First line\nsecond", { html: "<p>Rich</p>" }], { label: "Open", url: "https://desk.test/x?a=1&b=2" });
  it("fit a phone and a dark page", () => {
    expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toMatch(/@media only screen and \(max-width:480px\)\{[^@]*\.card\{/);
    expect(html).toMatch(/@media \(prefers-color-scheme:dark\)\{[^@]*\.ink/);
  });
  it("still escape words and keep the button and formatted text", () => {
    expect(html).toContain("Approve &lt;this&gt;");
    expect(html).not.toContain("<this>");
    expect(html).toContain("First line<br>second");
    expect(html).toContain("<p>Rich</p>");
    expect(html).toContain('href="https://desk.test/x?a=1&amp;b=2"');
  });
  it("take a last line inside the text, before a note about files left out", () => {
    const both = withFilesNote(withNote(html, "One <b>line</b>."), ["big.pdf"]);
    expect(both).toContain("One &lt;b&gt;line&lt;/b&gt;.");
    expect(both.indexOf("One &lt;b&gt;")).toBeLessThan(both.indexOf("Not attached (too large for email): big.pdf."));
    expect(both.indexOf("Not attached")).toBeLessThan(both.indexOf(">Open<"));
  });
});