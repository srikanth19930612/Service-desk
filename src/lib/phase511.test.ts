// Phase 511: the mails to technicians and approvers in the desk's look.
import { describe, expect, it } from "vitest";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { withMailLook } from "@/lib/mail/staff-layout";
import { recordButtonsHtml } from "@/lib/requests/approval-links";

const LOGO = "https://desk.example/instance-logo?v=a&b=1";

describe("a staff mail", () => {
  const html = renderEmailHtml("Approval needed: SR-35", ["Meera Iyer asks you.\nPlease decide.", { html: recordButtonsHtml("change", 7) }], { label: "Open", url: "https://desk.example/changes/7?a=1&b=2" });

  it("has a banner with the title, the words, the decision buttons and the link button", () => {
    expect(html).toMatch(/<h1 class="head"[^>]*>Approval needed: SR-35<\/h1>/);
    expect(html).toContain("Meera Iyer asks you.<br>Please decide.");
    expect(html).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>[\s\S]*>Open</);
    expect(html).toContain('href="https://desk.example/changes/7?a=1&amp;b=2"');
  });

  it("goes out in the organisation's colour, with its logo", () => {
    const sent = withMailLook(html, { main: "#1f0a4d", logo: LOGO });
    expect(sent.match(/bgcolor="#1f0a4d" style="background-color:#1f0a4d;/g)).toHaveLength(2);
    expect(sent).not.toContain("#5d34dc");
    expect(sent).toContain('<img src="https://desk.example/instance-logo?v=a&amp;b=1"');
    // The two decisions keep the colours that tell them apart.
    expect(sent).toContain("background:#15803d");
    expect(sent).toContain("background:#b91c1c");
  });

  it("stays whole without a logo or with a colour that is none", () => {
    const sent = withMailLook(html, { main: "red;x", logo: null });
    expect(sent).toContain('bgcolor="#5d34dc"');
    expect(sent).not.toMatch(/<img|<!--logo-->|red;x/);
  });

  it("leaves a mail of another layout alone", () => {
    const other = '<table><tr><td bgcolor="#123456" style="background-color:#123456">Hi</td></tr></table>';
    expect(withMailLook(other, { main: "#1f0a4d", logo: LOGO })).toBe(other);
  });

  it("makes addresses in the words links, without the mark after them, and lets nothing else through", () => {
    const h = renderEmailHtml("T", ["See https://desk.example/a?x=1&y=2. Or <https://desk.example/b>, \"https://desk.example/c\"", 'https://desk.example/"onmouseover="x()']);
    for (const url of ["https://desk.example/a?x=1&amp;y=2", "https://desk.example/b", "https://desk.example/c"]) expect(h).toContain(`<a href="${url}" style="color:#4338ca">${url}</a>`);
    expect(h).not.toMatch(/<a [^>]*onmouseover="/);
    expect(h).not.toContain("<https:");
  });
});
