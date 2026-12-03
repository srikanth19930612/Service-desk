// Phase 273: which changes made after an edit page was drawn a save would replace, and how they read.
import { describe, expect, it } from "vitest";
import { collisionLines, collisionMessage, collisions, pageMark, postedSeenMark, readSeenMark, type UnseenChange } from "./edit-collisions";

const at = new Date("2032-03-10T10:42:00Z");
const unseen: UnseenChange[] = [
  { field: "technicianId", label: "Technician", by: "Meera", at, to: "Rahul" },
  { field: "priorityId", label: "Priority", by: "The system", at, to: null },
  { field: "cf.floor", label: "Floor", by: "Meera", at, to: "3" },
];

describe("collisions", () => {
  it("keeps only the unseen changes to fields this save changes", () => {
    expect(collisions([{ field: "technicianId" }, { field: "subject" }], unseen).map((u) => u.field)).toEqual(["technicianId"]);
    expect(collisions([{ field: "cf.floor" }], unseen).map((u) => u.label)).toEqual(["Floor"]);
    expect(collisions([{ field: "subject" }], unseen)).toEqual([]);
    expect(collisions([], unseen)).toEqual([]);
  });
});

describe("collisionLines", () => {
  it("says what each field was changed to, by whom and when", () => {
    const [technician, priority] = collisionLines(unseen.slice(0, 2), "UTC");
    expect(technician).toMatch(/^Technician: changed to Rahul by Meera, .*10:42.*\.$/);
    expect(priority).toMatch(/^Priority: changed to none by The system, /);
  });

  it("shortens a long value", () => {
    const [line] = collisionLines([{ ...unseen[0], label: "Description", to: "x".repeat(200) }], "UTC");
    expect(line).toContain(`to ${"x".repeat(79)}… by`);
  });

  // Phase 332: a date reads as the History shows it, not as the text the history keeps.
  it("writes a day as that day, and a moment with its time in the person's zone", () => {
    const required = { field: "requiredBy", label: "Required by", by: "Meera", at, to: "2027-01-14T00:00:00.000Z" };
    const [day] = collisionLines([required], "America/New_York", "PurchaseOrder");
    expect(day).toMatch(/^Required by: changed to 14 Jan 2027 by Meera, /);
    const due = { field: "dueAt", label: "Due by", by: "Meera", at, to: "2027-01-14T09:30:00.000Z" };
    const [moment] = collisionLines([due], "Asia/Kolkata", "Request");
    expect(moment).toMatch(/^Due by: changed to 14 Jan 2027, .*3:00.* by Meera, /);
    expect(moment).not.toContain("T09:30");
  });

  // Phase 336: the portal names people and statuses as its History does.
  describe("on the portal", () => {
    const voice = { viewerId: "u-requester", statusName: (n: string) => (n === "On hold" ? "Waiting" : n) };
    const by = (who: Partial<UnseenChange>) => collisionLines([{ field: "subject", label: "Subject", by: "Console name", at, to: "Printer", ...who }], "UTC", "Request", voice)[0];

    it("calls the requester's own change yours", () => {
      expect(by({ actorId: "u-requester", actorName: "Asha Requester" })).toMatch(/^Subject: changed to Printer by you, /);
    });

    it("calls the system's change, or one by someone no longer known, the service desk's", () => {
      expect(by({ actorId: null, actorName: null, system: true })).toMatch(/ by the service desk, /);
      expect(by({ actorId: "u-gone", actorName: null })).toMatch(/ by the service desk, /);
    });

    it("names a technician, as the History does", () => {
      expect(by({ actorId: "u-meera", actorName: "Meera" })).toMatch(/ by Meera, /);
    });

    it("names a status as requesters see it", () => {
      const [line] = collisionLines([{ field: "statusId", label: "Status", by: "Meera", at, to: "On hold", actorId: "u-meera", actorName: "Meera" }], "UTC", "Request", voice);
      expect(line).toMatch(/^Status: changed to Waiting by Meera, /);
    });

    it("leaves the console's wording as it was", () => {
      const [system, own] = collisionLines(
        [
          { field: "subject", label: "Subject", by: "The system", at, to: "Printer", actorId: null, actorName: null, system: true },
          { field: "statusId", label: "Status", by: "Asha Requester", at, to: "On hold", actorId: "u-requester", actorName: "Asha Requester" },
        ],
        "UTC",
        "Request",
      );
      expect(system).toMatch(/ by The system, /);
      expect(own).toMatch(/^Status: changed to On hold by Asha Requester, /);
    });
  });
});

describe("readSeenMark", () => {
  it("reads a posted time, and nothing else", () => {
    expect(readSeenMark(at.toISOString())?.getTime()).toBe(at.getTime());
    expect(readSeenMark("1970-01-01T00:00:00.000Z")?.getTime()).toBe(0);
    expect(readSeenMark("")).toBeNull();
    expect(readSeenMark("not a time")).toBeNull();
    expect(readSeenMark(null)).toBeNull();
  });

  it("is not read from a form whose person chose to save anyway (Phase 274)", () => {
    const form = (overwrite: boolean) => {
      const f = new FormData();
      f.set("seenHistory", at.toISOString());
      if (overwrite) f.set("overwrite", "on");
      return f;
    };
    expect(postedSeenMark(form(false))?.getTime()).toBe(at.getTime());
    expect(postedSeenMark(form(true))).toBeNull();
    // Phase 334: the page's own mark is still read, to tell its old assignment from a choice.
    expect(pageMark(form(true))?.getTime()).toBe(at.getTime());
    expect(pageMark(new FormData())).toBeNull();
  });
});

describe("collisionMessage", () => {
  it("names the kind of record", () => {
    expect(collisionMessage("problem")).toBe("This problem was changed after you opened this page. Saving would replace those changes with the values here.");
    // Phase 276: the milestone's and the order's own words.
    expect(collisionMessage("milestone")).toMatch(/^This milestone was changed /);
    expect(collisionMessage("purchase order")).toMatch(/^This purchase order was changed /);
  });
});
