import { describe, expect, it } from "vitest";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { markMentionsHtml } from "@/lib/requests/mentions";
import { htmlParagraphs } from "@/lib/requests/notify";
import { htmlFor } from "./sanitize";

describe("htmlFor", () => {
  it("keeps cleaned formatting only when its text is the stored text", () => {
    expect(htmlFor("Hi there", "<p>Hi <strong>there</strong><script>x()</script></p>")).toBe("<p>Hi <strong>there</strong></p>");
    expect(htmlFor("Something else", "<p>Hi <strong>there</strong></p>")).toBeNull();
    expect(htmlFor("Hi", null)).toBeNull();
    expect(htmlFor("", "<p></p>")).toBeNull();
  });
});

describe("mail paragraphs with formatting", () => {
  const values = { "comment.body": "Restart it\n\nThen log in", "request.ref": "INC-7", "actor.name": "Ana" };

  it("gives a placeholder that stands alone its formatting, and keeps the rest as text", () => {
    const parts = htmlParagraphs("{{comment.body}}\n\n--\n{{actor.name}}, Service Desk\nReference: {{request.ref}}", values, {
      "comment.body": '<ol><li><p>Restart it</p></li></ol><p>Then <a href="javascript:x()">log in</a><img src=x onerror=y></p>',
    });
    expect(parts).toEqual([{ html: '<ol><li><p>Restart it</p></li></ol><p>Then <a rel="noopener noreferrer nofollow" target="_blank">log in</a></p>' }, "--\nAna, Service Desk\nReference: INC-7"]);
  });

  it("falls back to the text when there is no formatting or the placeholder shares its paragraph", () => {
    expect(htmlParagraphs("{{comment.body}}", values, {})).toEqual(["Restart it", "Then log in"]);
    expect(htmlParagraphs("Message: {{comment.body}}", values, { "comment.body": "<p><strong>x</strong></p>" })).toEqual(["Message: Restart it", "Then log in"]);
  });

  it("puts formatted paragraphs into the mail as they are and escapes text ones", () => {
    const html = renderEmailHtml("Re: <test>", [{ html: "<p><strong>Done</strong></p>" }, "a < b"]);
    expect(html).toContain('<div style="margin:0 0 12px"><p><strong>Done</strong></p></div>');
    expect(html).toContain("a &lt; b");
    expect(html).toContain("Re: &lt;test&gt;");
  });
});

describe("markMentionsHtml", () => {
  it("marks real mentions, reads others as @Name, escapes names and never crosses a tag", () => {
    const html = "<p>Ask @[Ana Lee] and @[Bo &amp; Co] or @[Nobody]. Not @[a<strong>b]</strong></p>";
    const out = markMentionsHtml(html, new Set(["Ana Lee", "Bo & Co"]));
    expect(out).toContain('<span data-mention class="rounded bg-indigo-50 px-0.5 font-medium text-indigo-700">@Ana Lee</span>');
    expect(out).toContain(">@Bo &amp; Co</span>");
    expect(out).toContain("or @Nobody.");
    expect(out).toContain("Not @[a<strong>b]</strong>");
  });
});
