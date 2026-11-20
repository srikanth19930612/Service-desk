// Phase 264: date additional fields compared as days. On real requests, the list's advanced filter
// (a database filter) and the rules (evaluated on the request) agree for after, before and ranges;
// an emptied value is never before and other text never after. On real problems, a custom view
// compares a date field with days and periods, and an old view's text condition still filters.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { PROBLEM_CRITERIA } from "@/lib/custom-view-catalogues";
import { customKindsOf } from "@/lib/custom-view-fields";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { parseCriteria as parseViewCriteria, type Clock, type Condition as ViewCondition } from "@/lib/record-criteria";
import { criteriaWhere as viewWhere } from "@/lib/record-criteria-where";
import { evaluateCriteria, parseCriteria, type Condition } from "@/lib/requests/criteria";
import { customSubject } from "@/lib/requests/criteria-fields";
import { criteriaWhere } from "@/lib/requests/criteria-where";
import { parseValues } from "@/lib/requests/custom-fields";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p264.int.test";
const P = "INTP264 ";
const DUE = "intp264_due";
const PDUE = "intp264_pdue";
// Thursday 12 November 2026, 15:30 in Kolkata.
const clock: Clock = { now: new Date("2026-11-12T10:00:00Z"), zone: "Asia/Kolkata", firstWeekday: 1 };
let tech = { id: "", name: "", type: "user" as const };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const pids = (await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...pids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...pids] } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.problem.deleteMany({ where: { id: { in: pids } } });
  await db.customField.deleteMany({ where: { key: DUE } });
  await db.recordField.deleteMany({ where: { key: PDUE } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P264 tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  const requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P264 requester", userType: "REQUESTER" } })).id;
  await db.customField.create({ data: { key: DUE, label: "INTP264 Due", type: "DATE" } });
  await db.recordField.create({ data: { module: "PROBLEM", key: PDUE, label: "INTP264 Review by", type: "DATE" } });
  // Dates as the form keeps them; an emptied one, none, and (written directly) text that is no day.
  for (const [name, due] of [
    ["march", "2026-03-05"],
    ["may", "2026-05-10"],
    ["july", "2026-07-20"],
    ["emptied", ""],
    ["none", undefined],
    ["soon", "soon"],
  ] as const) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId: requester }, tech);
    await db.request.update({ where: { id: r.id }, data: { customFields: due === undefined ? {} : { [DUE]: due } } });
  }
  for (const [name, due] of [
    ["october", "2026-10-20"],
    ["november", "2026-11-03"],
    ["january", "2027-01-15"],
    ["emptied", ""],
    ["none", undefined],
  ] as const) {
    const p = await createProblem({ title: `${P}${name}` }, tech);
    await db.problem.update({ where: { id: p.id }, data: { customFields: due === undefined ? {} : { [PDUE]: due } } });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The requests the advanced filter keeps, and those the rules would match, which must agree. */
async function both(conditions: Condition[]) {
  const c = parseCriteria({ match: "all", conditions });
  if (!c) throw new Error("conditions refused");
  const listed = (await db.request.findMany({ where: { AND: [{ subject: { startsWith: P } }, criteriaWhere(c)] }, select: { subject: true } })).map((r) => r.subject.slice(P.length)).sort();
  const all = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { subject: true, customFields: true } });
  const defs = await db.customField.findMany({ where: { key: DUE } });
  const ruled = all.filter((r) => evaluateCriteria(c, { subject: r.subject, ...customSubject(parseValues(r.customFields), defs) })).map((r) => r.subject.slice(P.length)).sort();
  expect(listed).toEqual(ruled);
  return listed;
}

const f = `cf.${DUE}`;

describe("date comparisons in request conditions", () => {
  it("compare days in the list filter and the rules alike", async () => {
    expect(await both([{ field: f, operator: "gt", value: "2026-05-10" }])).toEqual(["july"]);
    expect(await both([{ field: f, operator: "gte", value: "2026-05-10" }])).toEqual(["july", "may"]);
    // An emptied value ("") sorts before every day, but is never before one.
    expect(await both([{ field: f, operator: "lt", value: "2026-05-10" }])).toEqual(["march"]);
    expect(await both([{ field: f, operator: "lte", value: "2026-05-10" }])).toEqual(["march", "may"]);
  });

  it("take a range either way round; not between keeps the requests without a day", async () => {
    expect(await both([{ field: f, operator: "between", value: ["2026-07-31", "2026-05-01"] }])).toEqual(["july", "may"]);
    expect(await both([{ field: f, operator: "notBetween", value: ["2026-05-01", "2026-07-31"] }])).toEqual(["emptied", "march", "none", "soon"]);
  });

  it("still find a day with 'is', and join with the other conditions", async () => {
    expect(await both([{ field: f, operator: "is", value: ["2026-05-10"] }])).toEqual(["may"]);
    expect(await both([{ field: f, operator: "gt", value: "2026-01-01" }, { field: "subject", operator: "contains", value: "a" }])).toEqual(["march", "may"]);
  });
});

/** The problems a custom view's conditions keep, as the list reads a view: checked first, then filtered. */
async function kept(conditions: ViewCondition[]) {
  const kinds = await customKindsOf("problems");
  const { criteria, dropped } = parseViewCriteria({ match: "all", conditions }, PROBLEM_CRITERIA, kinds);
  const where = viewWhere(criteria, PROBLEM_CRITERIA, clock, kinds) as Prisma.ProblemWhereInput;
  const rows = await db.problem.findMany({ where: { AND: [{ title: { startsWith: P } }, where] }, select: { title: true } });
  return { names: rows.map((r) => r.title.slice(P.length)).sort(), dropped };
}

const pf = `cf.${PDUE}`;

describe("date additional fields in custom views", () => {
  it("are a date kind", async () => {
    expect((await customKindsOf("problems"))[PDUE]).toBe("date");
  });

  it("compare days and periods in the desk's time zone", async () => {
    expect((await kept([{ field: pf, operator: "is", value: "this_month" }])).names).toEqual(["november"]);
    expect((await kept([{ field: pf, operator: "gt", value: "2026-11-30" }])).names).toEqual(["january"]);
    expect((await kept([{ field: pf, operator: "lt", value: "this_month" }])).names).toEqual(["october"]);
    expect((await kept([{ field: pf, operator: "gte", value: "last_month" }])).names).toEqual(["january", "november", "october"]);
  });

  it("take a range of a period and a day either way round; is not and not between keep problems without a day", async () => {
    expect((await kept([{ field: pf, operator: "between", value: ["2026-11-05", "last_month"] }])).names).toEqual(["november", "october"]);
    expect((await kept([{ field: pf, operator: "notBetween", value: ["last_month", "2026-11-05"] }])).names).toEqual(["emptied", "january", "none"]);
    expect((await kept([{ field: pf, operator: "isNot", value: "this_month" }])).names).toEqual(["emptied", "january", "none", "october"]);
    expect((await kept([{ field: pf, operator: "isEmpty" }])).names).toEqual(["emptied", "none"]);
  });

  it("keep an old view's text condition, and leave out a comparison that names no day", async () => {
    const old = await kept([{ field: pf, operator: "contains", value: "2026-1" }]);
    expect(old).toEqual({ names: ["november", "october"], dropped: 0 });
    const bad = await kept([
      { field: pf, operator: "gt", value: "soon" },
      { field: pf, operator: "lt", value: "2027-01-01" },
    ]);
    expect(bad).toEqual({ names: ["november", "october"], dropped: 1 });
  });
});
