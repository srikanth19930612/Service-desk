// Phase 420: pictures in formatted text: what the cleaner keeps of an <img>, how a posted picture
// becomes a pointer to its attachment, and how it shows on a page and in a mail.
import { describe, expect, it } from "vitest";
import { storedFiles } from "@/lib/storage";
import { mailReadyHtml, pictureCid } from "./mail-html";
import { inlineIndexes, MAX_PICTURE_BYTES, pictureFileName, pictureIds, picturesRefusal, placePictures, showPictures, sniffPicture } from "./pictures";
import { htmlFor, htmlToText, richFromHtml, sanitizeRichHtml } from "./sanitize";

const A = "cmabcdefghij0123456789xy";
const B = "cmzyxwvutsrq9876543210ab";
const bytes = (...b: number[]) => Uint8Array.from([...b, ...new Array(16).fill(0)]);

describe("what stays of a picture", () => {
  it("nothing, where a field takes no pictures", () => {
    expect(sanitizeRichHtml(`<p>See <img src="https://evil.example/x.png" data-attachment="${A}"> here</p>`)).toBe("<p>See  here</p>");
    expect(htmlToText(sanitizeRichHtml(`<p><img data-inline="0"></p>`))).toBe("");
  });

  it("only a pointer to a posted picture or to an attachment, never an address", () => {
    const clean = sanitizeRichHtml(`<p>See <img src="blob:http://x/1" data-inline="0" alt=' the  error "box" ' onerror="x()" width="900" style="x"></p><p><img src="https://evil.example/t.gif"><img data-attachment="${A}" src="/attachments/${A}?inline=1"></p>`, { pictures: true });
    expect(clean).toBe(`<p>See <img data-inline="0" alt="the error &quot;box&quot;" /></p><p><img data-attachment="${A}" /></p>`);
    expect(clean).not.toMatch(/src=|blob:|evil|onerror|width|style/);
  });

  it("keeps no mention token in a description", () => {
    expect(sanitizeRichHtml(`<p><img data-attachment="${A}" alt="see @[Asha Rao] here"></p>`, { pictures: true })).toBe(`<p><img data-attachment="${A}" alt="see @Asha Rao here" /></p>`);
  });

  it("refuses a pointer that is not an id or a small number", () => {
    expect(sanitizeRichHtml(`<p><img data-attachment="../../etc/passwd"><img data-inline="-1"><img data-inline="123"><img data-attachment="${A}&x=1"></p>`, { pictures: true })).toBe("<p></p>");
  });

  it("reads as [picture] in the plain text, so a reply that is only a screenshot has words", () => {
    const { text, html } = richFromHtml(`<p>Look:</p><p><img src="blob:x" data-inline="0"></p>`, { pictures: true });
    expect(text).toBe("Look:\n\n[picture]");
    expect(htmlFor(text, html, { pictures: true })).toBe(html);
    expect(richFromHtml(`<p><img src="blob:x" data-inline="0"></p>`, { pictures: true }).text).toBe("[picture]");
    // Without pictures the same post is an empty message.
    expect(richFromHtml(`<p><img src="blob:x" data-inline="0"></p>`)).toEqual({ text: "", html: null });
  });
});

describe("placing posted pictures", () => {
  const posted = `<p>One <img data-inline="0" alt="first" /> two <img data-inline="3" /> three <img data-attachment="${B}" /> four <img data-attachment="${A}" /></p>`;

  it("finds which of the form's pictures the text uses", () => {
    expect(inlineIndexes(posted)).toEqual([0, 3]);
    expect(inlineIndexes("<p>none</p>")).toEqual([]);
  });

  it("points each at its attachment, and drops what has none or is not the record's own", () => {
    expect(placePictures(posted, { 0: A })).toBe(`<p>One <img data-attachment="${A}" alt="first" /> two  three  four <img data-attachment="${A}" /></p>`);
    expect(placePictures(posted, {}, [B])).toBe(`<p>One  two  three <img data-attachment="${B}" /> four </p>`);
    expect(pictureIds(placePictures(posted, { 0: A, 3: B }))).toEqual([A, B]);
  });

  it("keeps the text and the stored HTML in step", () => {
    const placed = placePictures(posted, { 0: A });
    expect(htmlFor(htmlToText(placed), placed, { pictures: true })).toBe(placed);
  });
});

describe("showing a picture", () => {
  it("on a page, from the address its record guards", () => {
    expect(showPictures(`<p><img data-attachment="${A}" alt="the box" /><img data-inline="0" /></p>`)).toBe(`<p><img src="/attachments/${A}?inline=1" alt="the box" loading="lazy" /></p>`);
    // Opened in the editor it keeps its pointer, and cleans back to what is stored when posted again.
    const editable = showPictures(`<p><img data-attachment="${A}" alt="the box" /></p>`, { editable: true });
    expect(editable).toBe(`<p><img src="/attachments/${A}?inline=1" data-attachment="${A}" alt="the box" loading="lazy" /></p>`);
    expect(sanitizeRichHtml(editable, { pictures: true })).toBe(`<p><img data-attachment="${A}" alt="the box" /></p>`);
    // A picture copied from a page has no pointer, so pasted elsewhere it is nobody's.
    expect(sanitizeRichHtml(showPictures(`<p><img data-attachment="${A}" /></p>`), { pictures: true })).toBe("<p></p>");
  });

  it("in a mail, from the file the mail carries, or in words when it carries none", () => {
    const clean = `<p>See <img data-attachment="${A}" alt="the box" /> and <img data-attachment="${B}" /></p>`;
    expect(mailReadyHtml(clean, [A])).toBe(`<p>See <img src="cid:${pictureCid(A)}" alt="the box" style="max-width:100%;height:auto;border:0"> and [picture]</p>`);
    expect(mailReadyHtml(clean)).toBe("<p>See [picture: the box] and [picture]</p>");
  });
});

describe("a picture file", () => {
  it("is told by its first bytes", () => {
    expect(sniffPicture(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffPicture(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffPicture(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBe("image/gif");
    expect(sniffPicture(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>x()</script></svg>"))).toBeNull();
    expect(sniffPicture(new TextEncoder().encode("GIF8 is not enough"))).toBeNull();
    expect(pictureFileName(0, "image/png")).toBe("pasted-picture-1.png");
    expect(pictureFileName(2, "image/jpeg")).toBe("pasted-picture-3.jpg");
  });

  it("has limits", () => {
    expect(picturesRefusal([{ size: 10 }])).toBeNull();
    expect(picturesRefusal([{ size: MAX_PICTURE_BYTES + 1 }])).toMatch(/larger than 5 MB/);
    expect(picturesRefusal(new Array(11).fill({ size: 1 }))).toMatch(/at most 10/);
    expect(picturesRefusal(new Array(3).fill({ size: MAX_PICTURE_BYTES - 1 }))).toMatch(/10 MB together/);
  });

  it("keeps its Content-ID in a mail's file list only when it is one of ours", () => {
    const file = { storageKey: "a/b", fileName: "p.png", mimeType: "image/png", size: 3 };
    expect(storedFiles([{ ...file, cid: pictureCid(A) }, { ...file, cid: "x> <y" }, { ...file }])).toEqual([{ ...file, cid: pictureCid(A) }, file, file]);
  });
});