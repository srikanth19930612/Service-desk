// Phase 447: the conversation in an escalation's mail reads first message to last, plain and formatted,
// names each message's files and the private notes left out, and stays within one mail.
import { describe, expect, it, vi } from "vitest";
import { sanitizeRichHtml } from "@/lib/rich-text/sanitize";
import { renderConversation, type ConversationMessage } from "./conversation-mail";

vi.mock("@/lib/db", () => ({ db: {} }));

const message = (body: string, extra: Partial<ConversationMessage> = {}): ConversationMessage => ({ who: "Asha", what: "message", at: "1 Jan", body, bodyHtml: null, files: [], ...extra });

describe("the conversation in a mail", () => {
  it("keeps the order, the files and the formatting, and says what was left out", () => {
    const c = renderConversation([message("One\ntwo"), message("Bold", { bodyHtml: "<p><strong>Bold</strong></p>", files: ["log.txt"] })], 2);
    expect(c.text.indexOf("One")).toBeLessThan(c.text.indexOf("Bold"));
    expect(c.text).toContain("Files: log.txt");
    expect(c.text).toContain("2 private notes are on the request page only.");
    expect(c.html).toContain("One<br>two");
    expect(c.html).toContain("<p><strong>Bold</strong></p>");
    // Only tags the cleaner keeps: nothing is lost on the way into the mail.
    expect(sanitizeRichHtml(c.html).replace(/<(br|hr) ?\/?>/g, "<$1>")).toBe(c.html);
  });

  it("escapes what people typed", () => {
    const c = renderConversation([message("<script>x</script>", { who: "<b>Eve</b>", files: ["<i>.txt"] })], 0);
    expect(c.html).not.toMatch(/<script|<b>|<i>/);
  });

  it("keeps the first message and the newest when it is too long", () => {
    const c = renderConversation([message("first"), message("old ".repeat(20)), message("newest")], 0, 40);
    expect(c.text).toContain("first");
    expect(c.text).toContain("newest");
    expect(c.text).not.toContain("old old");
    expect(c.text).toContain("1 message is left out here");
    expect(renderConversation([], 0)).toEqual({ text: "", html: "" });
  });
});
