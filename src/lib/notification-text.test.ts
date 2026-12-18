import { describe, expect, it } from "vitest";
import { noticeBody, noticeLink } from "./notification-text";

const APP = "https://desk.example.com";

describe("noticeLink", () => {
  it("keeps the first link to this site, as a path", () => {
    expect(noticeLink(`Assigned to you.\n\n${APP}/requests/42\n\nhttps://other.example/x`, APP)).toBe("/requests/42");
    expect(noticeLink(`See ${APP}/approvals.`, APP)).toBe("/approvals");
    expect(noticeLink(`Open ${APP}/changes/3?tab=cab#votes`, `${APP}/`)).toBe("/changes/3?tab=cab#votes");
  });

  it("never copies links to other sites or one-time secrets", () => {
    expect(noticeLink("https://evil.example/requests/1", APP)).toBeNull();
    expect(noticeLink(`${APP}.evil.example/requests/1`, APP)).toBeNull();
    expect(noticeLink(`${APP}/reset-password?token=abc`, APP)).toBeNull();
    // SEC-27: reset and invite links carry the token after "#" now.
    expect(noticeLink(`${APP}/reset-password#token=abc`, APP)).toBeNull();
    expect(noticeLink(`${APP}/reset-password#token=abc then ${APP}/requests/7`, APP)).toBe("/requests/7");
    expect(noticeLink(`${APP}/survey/tok123`, APP)).toBeNull();
    expect(noticeLink(`${APP}/reset-password?token=abc then ${APP}/requests/7`, APP)).toBe("/requests/7");
    expect(noticeLink("no links here", APP)).toBeNull();
  });
});

describe("noticeBody", () => {
  it("summarises the first paragraph without links", () => {
    expect(noticeBody(`Pat assigned INC-4 to you.\n\n${APP}/requests/4`)).toBe("Pat assigned INC-4 to you.");
    expect(noticeBody(`${APP}/x\n\nSecond`)).toBe("Second");
    expect(noticeBody("x".repeat(400))!.length).toBe(300);
    expect(noticeBody("  \n\n ")).toBeNull();
  });
});
