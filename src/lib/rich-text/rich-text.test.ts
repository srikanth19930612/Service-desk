import { describe, expect, it } from "vitest";
import { htmlToText, richFromHtml, sanitizeRichHtml, takeRichText } from "./sanitize";
import { editorHtml, escapeHtml, htmlFieldName, textToHtml } from "./text";

describe("sanitizeRichHtml", () => {
  it("keeps the editor's formatting", () => {
    const html = "<p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s> <code>x</code></p><ul><li><p>one</p></li></ul><ol start=\"3\"><li><p>three</p></li></ol><blockquote><p>q</p></blockquote><h2>H</h2><hr>";
    expect(sanitizeRichHtml(html)).toBe(
      "<p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s> <code>x</code></p><ul><li><p>one</p></li></ul><ol start=\"3\"><li><p>three</p></li></ol><blockquote><p>q</p></blockquote><h2>H</h2><hr />",
    );
  });

  it("drops scripts, styles, frames and drawings with their content", () => {
    const out = sanitizeRichHtml("<p>a</p><script>alert(1)</script><style>p{}</style><iframe src=x>f</iframe><svg><script>alert(2)</script></svg><p>b</p>");
    expect(out).toBe("<p>a</p><p>b</p>");
  });

  it("drops images, event handlers and style attributes", () => {
    expect(sanitizeRichHtml('<p onclick="x()" style="color:red">t<img src=x onerror=alert(1)></p>')).toBe("<p>t</p>");
  });

  it("refuses links that run script, whatever their spelling", () => {
    for (const href of ["javascript:alert(1)", "  javascript:alert(1)", "java&#x73;cript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "//evil.example/x"]) {
      const out = sanitizeRichHtml(`<p><a href="${href}">go</a></p>`);
      expect(out, href).not.toMatch(/href/);
      expect(out, href).toContain("go");
    }
  });

  it("keeps web and mail links, opening in a new tab without the opener", () => {
    expect(sanitizeRichHtml('<a href=" https://example.com/x?a=1&amp;b=2 " rel="opener" target="_self">x</a>')).toBe(
      '<a href="https://example.com/x?a=1&amp;b=2" rel="noopener noreferrer nofollow" target="_blank">x</a>',
    );
    expect(sanitizeRichHtml('<a href="mailto:ana@example.com">Ana</a>')).toContain('href="mailto:ana@example.com"');
  });

  it("turns older tags into the editor's", () => {
    expect(sanitizeRichHtml("<b>b</b><i>i</i><strike>s</strike><h1>t</h1><div>d</div><span>s</span>")).toBe("<strong>b</strong><em>i</em><s>s</s><h2>t</h2>ds");
  });
});

describe("htmlToText", () => {
  it("separates paragraphs by a blank line and keeps line breaks", () => {
    expect(htmlToText("<p>One<br>two</p><p>Three</p>")).toBe("One\ntwo\n\nThree");
  });

  it("writes lists as lines, numbered from their start", () => {
    expect(htmlToText("<p>Steps:</p><ol start=\"2\"><li><p>Restart</p></li><li><p>Log in</p><p>again</p></li></ol><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul><p>End</p>")).toBe(
      "Steps:\n\n2. Restart\n3. Log in\n  again\n\n- a\n  - b\n\nEnd",
    );
  });

  it("names a link's address after its text when they differ", () => {
    expect(htmlToText('<p>See <a href="https://example.com/kb">the guide</a> or <a href="https://example.com">https://example.com</a> or <a href="mailto:it@example.com">it@example.com</a>.</p>')).toBe(
      "See the guide (https://example.com/kb) or https://example.com or it@example.com.",
    );
  });

  it("decodes entities, collapses spaces and keeps code blocks as written", () => {
    expect(htmlToText("<p>  a  &amp;  b &lt;c&gt; </p><pre><code>x  = 1\n  y</code></pre>")).toBe("a & b <c>\n\nx  = 1\n  y");
  });

  it("gives empty text for an empty editor", () => {
    expect(htmlToText("<p></p>")).toBe("");
  });
});

describe("textToHtml and editorHtml", () => {
  it("escapes text and turns blank lines into paragraphs", () => {
    expect(textToHtml("a <b>\nline\n\n\nnext & last")).toBe("<p>a &lt;b&gt;<br>line</p><p>next &amp; last</p>");
    expect(textToHtml("  ")).toBe("");
    expect(textToHtml(null)).toBe("");
  });

  it("opens the formatted value when there is one, else the text", () => {
    expect(editorHtml("plain", "<p><strong>rich</strong></p>")).toBe("<p><strong>rich</strong></p>");
    expect(editorHtml("plain", null)).toBe("<p>plain</p>");
  });

  it("round-trips plain text through the editor's HTML", () => {
    const text = "Printer on floor 2\njams.\n\nTried: restart.";
    expect(htmlToText(sanitizeRichHtml(textToHtml(text)))).toBe(text);
    expect(escapeHtml(`"'`)).toBe("&quot;&#39;");
  });
});

describe("richFromHtml and takeRichText", () => {
  it("stores no HTML for an empty editor", () => {
    expect(richFromHtml("<p></p><p> </p>")).toEqual({ text: "", html: null });
  });

  it("replaces the posted text with the server's own and returns the clean HTML", () => {
    const fd = new FormData();
    fd.set("description", "whatever the browser said");
    fd.set(htmlFieldName("description"), '<p>Hi <strong>there</strong><script>x()</script></p><p><a href="javascript:x()">link</a></p>');
    const html = takeRichText(fd, "description");
    expect(html).toBe("<p>Hi <strong>there</strong></p><p><a rel=\"noopener noreferrer nofollow\" target=\"_blank\">link</a></p>");
    expect(fd.get("description")).toBe("Hi there\n\nlink");
    expect(fd.has(htmlFieldName("description"))).toBe(false);
  });

  it("leaves a plain form alone", () => {
    const fd = new FormData();
    fd.set("description", "plain");
    expect(takeRichText(fd, "description")).toBeUndefined();
    expect(fd.get("description")).toBe("plain");
  });
});
