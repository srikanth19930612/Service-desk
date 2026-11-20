// Phase 236: the request page's "View Requests by" dialog: its views, pages and range.
import { describe, expect, it } from "vitest";
import { PANE_BLOCKS } from "@/lib/request-layout";
import { REQUESTER_PAGE_SIZE, REQUESTER_VIEWS, requesterPage, requesterRange, requesterViewOf, requesterViewWhere } from "./requester-requests";

describe("the requester's requests dialog", () => {
  it("offers the reference's six views, all requests first", () => {
    expect(Object.values(REQUESTER_VIEWS)).toEqual(["All requests", "Pending requests", "Requests on hold", "Completed requests", "Open requests", "Closed requests"]);
    expect(requesterViewOf("on_hold")).toBe("on_hold");
    expect(requesterViewOf("toString")).toBe("all");
    expect(requesterViewOf(undefined)).toBe("all");
  });

  it("filters each view by status type, clock or the status itself", () => {
    expect(requesterViewWhere("all")).toEqual({});
    expect(requesterViewWhere("pending")).toEqual({ status: { statusType: "IN_PROGRESS" } });
    expect(requesterViewWhere("on_hold")).toEqual({ status: { statusType: "IN_PROGRESS", stopTimer: true } });
    expect(requesterViewWhere("completed")).toEqual({ status: { statusType: "COMPLETED" } });
    expect(requesterViewWhere("open")).toEqual({ status: { systemKey: "open" } });
    expect(requesterViewWhere("closed")).toEqual({ status: { systemKey: "closed" } });
  });

  it("pages ten at a time, within the pages there are", () => {
    expect(REQUESTER_PAGE_SIZE).toBe(10);
    expect(requesterPage("2", 25)).toBe(2);
    expect(requesterPage("9", 25)).toBe(3);
    expect(requesterPage("0", 25)).toBe(1);
    expect(requesterPage("x", 0)).toBe(1);
    expect([requesterRange(1, 3), requesterRange(3, 25), requesterRange(1, 0)]).toEqual(["1 - 3 of 3", "21 - 25 of 25", "0 - 0 of 0"]);
  });

  it("names the side panel's block after the requester's details", () => {
    expect(Object.fromEntries(PANE_BLOCKS).previous).toBe("Requester details");
  });
});
