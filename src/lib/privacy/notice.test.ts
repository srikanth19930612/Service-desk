// Phase 418: who is asked to acknowledge the privacy notice, and when its version goes up.
import { describe, expect, it } from "vitest";
import { nextNotice, noticeAsks, noticeDue, noticeShown, paragraphs, type PrivacyNotice } from "@/lib/privacy/notice";

const notice = (over: Partial<PrivacyNotice> = {}): PrivacyNotice => ({ enabled: true, title: "Privacy notice", text: "We keep your name.", version: 1, publishedAt: "2027-01-01T00:00:00.000Z", askTechnicians: true, askRequesters: true, ...over });
const now = new Date("2027-01-10T08:00:00Z");
const input = (over: Partial<Parameters<typeof nextNotice>[1]> = {}) => ({ enabled: true, title: "Privacy notice", text: "We keep your name.", askTechnicians: true, askRequesters: true, askAgain: false, ...over });

describe("who is asked", () => {
  it("nobody while it is off or empty", () => {
    expect(noticeShown(notice({ enabled: false }))).toBe(false);
    expect(noticeShown(notice({ text: "  \n " }))).toBe(false);
    expect(noticeAsks(notice({ enabled: false }), "TECHNICIAN")).toBe(false);
    expect(noticeAsks(notice({ version: 0 }), "TECHNICIAN")).toBe(false);
  });

  it("technicians and requesters each by their own switch", () => {
    expect(noticeAsks(notice({ askTechnicians: false }), "TECHNICIAN")).toBe(false);
    expect(noticeAsks(notice({ askTechnicians: false }), "REQUESTER")).toBe(true);
    expect(noticeAsks(notice({ askRequesters: false }), "REQUESTER")).toBe(false);
  });

  it("a person until they acknowledged the current version", () => {
    expect(noticeDue(notice(), { userType: "REQUESTER", privacyAckVersion: null })).toBe(true);
    expect(noticeDue(notice(), { userType: "REQUESTER", privacyAckVersion: 1 })).toBe(false);
    expect(noticeDue(notice({ version: 2 }), { userType: "REQUESTER", privacyAckVersion: 1 })).toBe(true);
    expect(noticeDue(notice({ askRequesters: false }), { userType: "REQUESTER", privacyAckVersion: null })).toBe(false);
  });
});

describe("a save", () => {
  const empty = notice({ enabled: false, text: "", version: 0, publishedAt: null });

  it("makes a first text version 1", () => {
    expect(nextNotice(empty, input(), now)).toMatchObject({ version: 1, publishedAt: now.toISOString(), text: "We keep your name." });
    expect(nextNotice(empty, input({ text: "   " , enabled: false }), now)).toMatchObject({ version: 0, publishedAt: null });
  });

  it("asks everyone again when the words change, not for line endings or a switch", () => {
    expect(nextNotice(notice(), input({ text: "We keep your name and email." }), now).version).toBe(2);
    expect(nextNotice(notice({ text: "One.\n\nTwo." }), input({ text: "One.\r\n\r\nTwo.\r\n" }), now)).toMatchObject({ version: 1, publishedAt: "2027-01-01T00:00:00.000Z" });
    expect(nextNotice(notice(), input({ askRequesters: false, title: "Your data", enabled: false }), now)).toMatchObject({ version: 1, askRequesters: false, title: "Your data", enabled: false });
  });

  it("asks everyone again on request", () => {
    expect(nextNotice(notice(), input({ askAgain: true }), now)).toMatchObject({ version: 2, publishedAt: now.toISOString() });
  });

  it("keeps a title", () => {
    expect(nextNotice(notice(), input({ title: "  " }), now).title).toBe("Privacy notice");
  });
});

describe("the text", () => {
  it("is parted into paragraphs at empty lines", () => {
    expect(paragraphs("One.\nStill one.\n\n\nTwo.\r\n\r\n  Three.  ")).toEqual(["One.\nStill one.", "Two.", "Three."]);
    expect(paragraphs("")).toEqual([]);
  });
});