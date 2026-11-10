import { describe, expect, it } from "vitest";
import { normaliseName, parseEmailCommands } from "./email-commands";

const opts = { marker: "##", delimiter: "@@" };

describe("parseEmailCommands", () => {
  it("ignores emails without the marker", () => {
    expect(parseEmailCommands("Printer broken", "@@Priority=High@@", opts)).toBeNull();
  });

  it("reads commands, strips them from the body and the marker from the subject", () => {
    const out = parseEmailCommands("## Printer broken", "Hello,\n@@Priority=High@@\n@@ Category = Hardware @@\nThe tray is stuck.\r\nThanks", opts)!;
    expect(out.commands).toEqual([
      { field: "Priority", value: "High", raw: "@@Priority=High@@" },
      { field: "Category", value: "Hardware", raw: "@@ Category = Hardware @@" },
    ]);
    expect(out.subject).toBe("Printer broken");
    expect(out.body).toBe("Hello,\nThe tray is stuck.\nThanks");
  });

  it("keeps text around a command on the same line and handles several per line", () => {
    const out = parseEmailCommands("Re: [INC-4] ##", "Done @@Status=Resolved@@ @@Level=Tier 2@@ now", opts)!;
    expect(out.commands.map((c) => [c.field, c.value])).toEqual([
      ["Status", "Resolved"],
      ["Level", "Tier 2"],
    ]);
    expect(out.body).toBe("Done   now");
    expect(out.subject).toBe("Re: [INC-4]");
  });

  it("does not span lines and caps the number of commands", () => {
    expect(parseEmailCommands("##", "@@Priority=\nHigh@@", opts)!.commands).toEqual([]);
    const many = Array.from({ length: 40 }, (_, i) => `@@Level=${i}@@`).join("\n");
    const out = parseEmailCommands("##", many, opts)!;
    expect(out.commands).toHaveLength(30);
    expect(out.ignoredCount).toBe(10);
  });

  it("works with other delimiters, including regex characters", () => {
    const out = parseEmailCommands("[cmd] x", "$$Priority=Low$$", { marker: "[cmd]", delimiter: "$$" })!;
    expect(out.commands[0]).toMatchObject({ field: "Priority", value: "Low" });
    expect(out.subject).toBe("x");
  });

  it("normalises field names", () => {
    expect(normaliseName("Request Type")).toBe("requesttype");
    expect(normaliseName("sub_category")).toBe("subcategory");
  });
});
