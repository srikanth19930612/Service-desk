import { describe, expect, it } from "vitest";
import { loopReason, stripQuotedReply } from "./email-utils";

const own = ["servicedesk@svntech.com"];

describe("loopReason", () => {
  it("ignores mail from our own address", () => {
    expect(loopReason({ fromAddress: "ServiceDesk@svntech.com", headers: {} }, own)).toMatch(/own address/);
  });

  it("ignores bounces and auto-replies", () => {
    expect(loopReason({ fromAddress: "MAILER-DAEMON@mx.example.com", headers: {} }, own)).not.toBeNull();
    expect(loopReason({ fromAddress: "a@b.com", headers: { "auto-submitted": "auto-replied" } }, own)).not.toBeNull();
    expect(loopReason({ fromAddress: "a@b.com", headers: { precedence: "bulk" } }, own)).not.toBeNull();
    expect(loopReason({ fromAddress: "a@b.com", headers: { "x-autoreply": "yes" } }, own)).not.toBeNull();
  });

  it("accepts normal mail", () => {
    expect(loopReason({ fromAddress: "a@b.com", headers: { "auto-submitted": "no" } }, own)).toBeNull();
    expect(loopReason({ fromAddress: "a@b.com", headers: null }, own)).toBeNull();
  });
});

describe("stripQuotedReply", () => {
  it("drops the quoted history", () => {
    const text = "Still broken, sorry.\n\nOn Mon, 12 Oct 2026 at 10:00, Service Desk wrote:\n> Please restart";
    expect(stripQuotedReply(text)).toBe("Still broken, sorry.");
  });

  it("keeps messages without quotes", () => {
    expect(stripQuotedReply("Line one\nLine two")).toBe("Line one\nLine two");
  });
});
