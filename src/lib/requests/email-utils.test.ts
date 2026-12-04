import { describe, expect, it } from "vitest";
import { loopReason, senderListed, stripQuotedReply, splitQuoted } from "./email-utils";

const own = ["servicedesk@svntech.com"];

describe("automatic senders that raise requests (Phase 338)", () => {
  it("match a full address, or every address of an @domain, and nothing else", () => {
    const list = ["alerts@monitor.example.com", "@dtil.in"];
    expect(senderListed("Alerts@Monitor.Example.com", list)).toBe(true);
    expect(senderListed("noreply@dtil.in", list)).toBe(true);
    expect(senderListed("noreply@sub.dtil.in", list)).toBe(false);
    expect(senderListed("noreply@notdtil.in", list)).toBe(false);
    expect(senderListed("other@monitor.example.com", list)).toBe(false);
    expect(senderListed("x@y.com", [])).toBe(false);
  });

  it("let a listed sender's automatic mail through, but never the desk's own address", () => {
    const alert = { fromAddress: "noreply@dtil.in", headers: { "auto-submitted": "auto-generated", precedence: "bulk" } };
    expect(loopReason(alert, own)).toBe("Automated sender");
    expect(loopReason(alert, own, ["@dtil.in"])).toBeNull();
    expect(loopReason({ fromAddress: "postmaster@other.com", headers: {} }, own, ["@dtil.in"])).toBe("Automated sender");
    expect(loopReason({ fromAddress: "servicedesk@svntech.com", headers: {} }, own, ["@svntech.com"])).toMatch(/own address/);
  });
});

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

describe("splitQuoted", () => {
  it("separates fresh text from replies and forwards", () => {
    expect(splitQuoted("New text\n\nOn Mon, Ann wrote:\n> old")).toEqual({ fresh: "New text\n", quoted: "On Mon, Ann wrote:\n> old" });
    expect(splitQuoted("FYI\n---------- Forwarded message ---------\nFrom: x").quoted).toMatch(/^-+ Forwarded message/);
    expect(splitQuoted("Begin forwarded message:\n@@Priority=High@@")).toEqual({ fresh: "", quoted: "Begin forwarded message:\n@@Priority=High@@" });
    expect(splitQuoted("Just text")).toEqual({ fresh: "Just text", quoted: "" });
  });
});
