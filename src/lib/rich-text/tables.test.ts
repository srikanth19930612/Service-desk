// Phase 419: tables in formatted text: what the cleaner keeps, their plain text, and their look in a mail.
import { describe, expect, it } from "vitest";
import { htmlParagraphs } from "@/lib/requests/notify";
import { mailReadyHtml } from "./mail-html";
import { htmlFor, htmlToText, richFromHtml, sanitizeRichHtml } from "./sanitize";

// What a spreadsheet puts on the clipboard, cut down: styles, widths, fonts and a colgroup.
const FROM_SHEET = `<table border=0 cellpadding=0 cellspacing=0 width=192 style='border-collapse:collapse;width:144pt'>
 <col width=64 span=3 style='width:48pt'>
 <tr height=20 style='height:15.0pt'>
  <td height=20 class=xl65 width=64 style='height:15.0pt;width:48pt'><b>Item</b></td>
  <td class=xl65 width=64>Qty</td>
 </tr>
 <tr height=20>
  <td height=20><font color="red">Switch</font></td>
  <td align=right x:num>4</td>
 </tr>
</table>`;

describe("a pasted table", () => {
  it("keeps its rows and cells, and nothing of its look", () => {
    const clean = sanitizeRichHtml(FROM_SHEET).replace(/\s+/g, "");
    expect(clean).toBe("<table><tr><td><strong>Item</strong></td><td>Qty</td></tr><tr><td>Switch</td><td>4</td></tr></table>");
  });

  it("keeps merged cells as small whole numbers only", () => {
    expect(sanitizeRichHtml('<table><tr><th colspan="2" rowspan="1" onclick="x()">A</th><td colspan="900">B</td><td rowspan="3" style="color:red">C</td><td colspan="2;x">D</td></tr></table>')).toBe(
      '<table><tr><th colspan="2">A</th><td>B</td><td rowspan="3">C</td><td>D</td></tr></table>',
    );
  });

  it("drops a caption and scripts inside it, and turns a footer into rows", () => {
    expect(sanitizeRichHtml("<table><caption>Stock</caption><tfoot><tr><td>Total<script>x()</script></td></tr></tfoot></table>")).toBe("<table><tbody><tr><td>Total</td></tr></tbody></table>");
  });

  it("reads as one line per row", () => {
    expect(htmlToText("<p>Stock:</p><table><thead><tr><th><p>Item</p></th><th><p>Qty</p></th></tr></thead><tbody><tr><td><p>Switch</p></td><td><p>4</p></td></tr><tr><td><p>Cable</p><p>blue</p></td><td></td></tr></tbody></table><p>Thanks</p>")).toBe(
      "Stock:\n\nItem | Qty\nSwitch | 4\nCable blue |\n\nThanks",
    );
    expect(htmlToText(sanitizeRichHtml(FROM_SHEET))).toBe("Item | Qty\nSwitch | 4");
  });

  it("is stored with the text it reads as", () => {
    const { text, html } = richFromHtml(FROM_SHEET);
    expect(text).toBe("Item | Qty\nSwitch | 4");
    expect(html).toContain("<table>");
    expect(htmlFor(text, html)).toBe(html);
    expect(htmlFor("Something else", html)).toBeNull();
  });
});

describe("a table in a mail", () => {
  it("carries its borders on its own tags", () => {
    const ready = mailReadyHtml('<p>Stock:</p><table><tbody><tr><th colspan="2">Item</th></tr><tr><td>Switch</td><td rowspan="2">4</td></tr></tbody></table>');
    expect(ready).toContain('<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 12px">');
    expect(ready).toContain('<th colspan="2" style="border:1px solid #cbd5e1;');
    expect(ready).toContain('<td style="border:1px solid #cbd5e1;');
    expect(ready).toContain('<td rowspan="2" style="border:1px solid #cbd5e1;');
    expect(ready.startsWith("<p>Stock:</p>")).toBe(true);
  });

  it("is what a reply's formatting becomes in the mail's paragraphs", () => {
    const [part] = htmlParagraphs("{{comment.body}}", { "comment.body": "Item | Qty\nSwitch | 4" }, { "comment.body": '<table><tbody><tr><td onclick="x()">Item</td><td>Qty</td></tr><tr><td>Switch</td><td>4</td></tr></tbody></table>' });
    expect(part).toMatchObject({ html: expect.stringContaining('<td style="border:1px solid #cbd5e1;') });
    expect(JSON.stringify(part)).not.toContain("onclick");
  });

  it("leaves text without a table, and tags that are not the cleaner's own, alone", () => {
    expect(mailReadyHtml("<p>Hello</p>")).toBe("<p>Hello</p>");
    const own = '<table role="presentation"><tr><td style="padding:0">x</td></tr></table>';
    expect(mailReadyHtml(own)).toBe(own);
  });
});