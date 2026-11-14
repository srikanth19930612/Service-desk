// Phase 174: the problem list's views, table settings, columns and custom view columns.
import { describe, expect, it } from "vitest";
import { catalogueOf, isViewModule, PROBLEM_CRITERIA, RECORD_FIELD_MODULE, VIEW_MODULES } from "./custom-view-catalogues";
import { chosenColumns, columnsOf } from "./list-columns";
import { orderFor, sortKeyOf } from "./list-table";
import { PROBLEM_STATUSES } from "./problems/labels";
import { COMPLETED_STATUSES, isProblemView, OPEN_STATUSES, PENDING_STATUSES, PROBLEM_SORTS, PROBLEM_VIEWS, problemViewOrder, problemViewWhere } from "./problems/list";
import { operatorsFor, parseCriteria } from "./record-criteria";
import { conditionWhere } from "./record-criteria-where";

const me = { userId: "u1" };
const mine = { technicianId: "u1" };
const open = { status: { in: ["OPEN", "IN_PROGRESS"] } };
const pending = { status: { in: ["PENDING"] } };
const completed = { status: { in: ["RESOLVED", "CLOSED", "CANCELLED"] } };

describe("problem views", () => {
  it("are the reference's, with ours kept, and every older key still works", () => {
    expect(Object.keys(PROBLEM_VIEWS)).toHaveLength(13);
    for (const old of ["open", "mine", "unassigned", "known", "closed", "all", "trash"]) expect(isProblemView(old)).toBe(true);
    expect(PROBLEM_VIEWS.mine).toBe("My open problems");
    expect(["constructor", "toString", "", undefined].some(isProblemView)).toBe(false);
  });

  it("group every status into exactly one type", () => {
    const grouped = [...OPEN_STATUSES, ...PENDING_STATUSES, ...COMPLETED_STATUSES];
    expect([...grouped].sort()).toEqual([...PROBLEM_STATUSES].sort());
  });

  it("filter by status type, and by the technician for 'my'", () => {
    expect(problemViewWhere("open", me)).toEqual(open);
    expect(problemViewWhere("pending", me)).toEqual(pending);
    expect(problemViewWhere("completed", me)).toEqual(completed);
    expect(problemViewWhere("closed", me)).toEqual({ status: "CLOSED" });
    expect(problemViewWhere("mine", me)).toEqual({ AND: [mine, open] });
    expect(problemViewWhere("myPending", me)).toEqual({ AND: [mine, pending] });
    expect(problemViewWhere("myCompleted", me)).toEqual({ AND: [mine, completed] });
    expect(problemViewWhere("myClosed", me)).toEqual({ AND: [mine, { status: "CLOSED" }] });
    expect(problemViewWhere("allMine", me)).toEqual(mine);
    expect(problemViewWhere("unassigned", me)).toEqual({ AND: [{ status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } }, { technicianId: null }] });
    expect(problemViewWhere("known", me)).toEqual({ knownError: true });
    expect(problemViewWhere("all", me)).toEqual({});
    expect(problemViewWhere("trash", me)).toEqual({});
  });

  it("sort newest first unless a column is picked", () => {
    expect(problemViewOrder()).toEqual([{ createdAt: "desc" }, { number: "desc" }]);
    expect(sortKeyOf(PROBLEM_SORTS, "due")).toBe("due");
    expect(sortKeyOf(PROBLEM_SORTS, "scheduledStart")).toBeNull(); // a change column
    expect(orderFor(PROBLEM_SORTS.closed, "asc")).toEqual([{ closedAt: { sort: "asc", nulls: "last" } }, { number: "desc" }]);
    expect(orderFor(PROBLEM_SORTS.number, "desc")).toEqual([{ number: "desc" }]);
  });
});

describe("problem List view columns", () => {
  it("start with the reference's five", () => {
    expect(chosenColumns("problems", null).map((c) => c.label)).toEqual(["Reported by", "Technician", "Category", "Priority", "Status"]);
    expect(columnsOf("problems").map((c) => c.key)).toEqual(expect.arrayContaining(["approval", "knownError", "lifeCycle", "closureCode", "due", "closed"]));
  });
});

describe("problem custom views", () => {
  it("each list has its own columns and additional fields; none falls back to another", () => {
    expect(VIEW_MODULES).toEqual(["changes", "releases", "problems", "projects", "purchases"]);
    expect(isViewModule("problems")).toBe(true);
    expect(isViewModule("requests")).toBe(false);
    expect(catalogueOf("problems")).toBe(PROBLEM_CRITERIA);
    expect(RECORD_FIELD_MODULE).toEqual({ changes: "CHANGE", releases: "RELEASE", problems: "PROBLEM", projects: "PROJECT", purchases: "PURCHASE" });
    expect(catalogueOf("problems").engineerId).toBeUndefined();
    expect(catalogueOf("problems").statusId).toBeUndefined(); // problems are not stage-based
  });

  it("test the problem's own status, approval state and known error", () => {
    const clock = { now: new Date("2026-11-13T06:00:00Z"), zone: "Asia/Kolkata", firstWeekday: 1 };
    const w = (field: string, operator: "is" | "isNot", value: string | string[]) => conditionWhere({ field, operator, value }, PROBLEM_CRITERIA, clock);
    expect(operatorsFor(PROBLEM_CRITERIA.status)).toEqual(["is", "isNot"]);
    expect(w("status", "is", ["PENDING", "OPEN"])).toEqual({ status: { in: ["PENDING", "OPEN"] } });
    expect(w("approvalStatus", "isNot", ["APPROVED"])).toEqual({ approvalStatus: { notIn: ["APPROVED"] } });
    expect(w("knownError", "is", "true")).toEqual({ knownError: true });
    expect(w("reportedBy", "is", "Ann")).toEqual({ reportedBy: { name: { equals: "Ann", mode: "insensitive" } } });
    expect(w("technicianId", "isNot", ["u1"])).toEqual({ OR: [{ technicianId: { notIn: ["u1"] } }, { technicianId: null }] });
  });

  it("refuse a change or release column in a problem view", () => {
    const raw = { conditions: [{ field: "stage", operator: "is", value: ["cab"] }, { field: "status", operator: "is", value: ["OPEN"] }] };
    expect(parseCriteria(raw, PROBLEM_CRITERIA, {})).toEqual({ criteria: { match: "all", conditions: [{ field: "status", operator: "is", value: ["OPEN"] }] }, dropped: 1 });
  });
});
