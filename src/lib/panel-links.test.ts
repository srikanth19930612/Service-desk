import { describe, expect, it } from "vitest";
import { isDrillList, recordLink } from "./panel-links";

describe("the records that open at the side (Phase 437)", () => {
  it("tells the lists a pop-up reads from other pages", () => {
    expect(["/requests", "/requests?view=open", "/releases?x=1"].map(isDrillList)).toEqual([true, true, true]);
    expect(["/requests/12", "/requestsx", "/activities", "/approvals"].map(isDrillList)).toEqual([false, false, false, false]);
  });

  it("reads a record's own address", () => {
    expect(recordLink("/requests/42")).toEqual({ kind: "request", number: 42 });
    expect(recordLink("/tasks/work/t1")).toEqual({ kind: "task", task: "work", id: "t1" });
    expect(recordLink("/activities/a1")).toEqual({ kind: "activity", id: "a1" });
    expect(recordLink("/reminders/r1")).toEqual({ kind: "reminder", id: "r1" });
    expect(recordLink("/announcements/n1")).toEqual({ kind: "announcement", id: "n1" });
  });

  it("leaves every other address to the browser", () => {
    for (const href of ["/requests", "/requests?view=open", "/requests/42?compose=reply#composer", "/requests/42/edit", "/requests/new", "/requests/0", "/reminders", "/announcements/new", "/activities/new", "/problems/3", "https://example.com/requests/42", "/portal/requests/42"]) expect(recordLink(href)).toBeNull();
  });
});
