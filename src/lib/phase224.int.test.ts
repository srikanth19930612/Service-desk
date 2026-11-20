// Phase 224: number comparisons in the request conditions, on real requests: the request list's
// advanced filter (a database filter) and the rules (evaluated on the request), number fields as
// numbers. "Is" on a number field now finds the number too.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { evaluateCriteria, parseCriteria, type Condition } from "@/lib/requests/criteria";
import { criteriaWhere } from "@/lib/requests/criteria-where";
import { customSubject } from "@/lib/requests/criteria-fields";
import { parseValues } from "@/lib/requests/custom-fields";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p224.int.test";
const P = "INTP224 ";
const SEATS = "intp224_seats";
let tech = { id: "", name: "", type: "user" as const };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.customField.deleteMany({ where: { key: SEATS } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P224 tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  tech = { id: t.id, name: t.name, type: "user" };
  const requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P224 requester", userType: "REQUESTER" } })).id;
  await db.customField.create({ data: { key: SEATS, label: "INTP224 Seats", type: "NUMBER" } });
  for (const [name, seats] of [
    ["few", 3],
    ["dozen", 12],
    ["half", 12.5],
    ["many", 120],
    ["none", undefined],
  ] as const) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId: requester }, tech);
    // Number fields keep JSON numbers, as the request form saves them.
    await db.request.update({ where: { id: r.id }, data: { customFields: seats === undefined ? {} : { [SEATS]: seats } } });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const criteria = (conditions: Condition[], match: "all" | "any" = "all") => {
  const c = parseCriteria({ match, conditions });
  if (!c) throw new Error("conditions refused");
  return c;
};

/** The requests the advanced filter keeps, and those the rules would match, which must agree. */
async function both(conditions: Condition[], match: "all" | "any" = "all") {
  const c = criteria(conditions, match);
  const rows = await db.request.findMany({ where: { AND: [{ subject: { startsWith: P } }, criteriaWhere(c)] }, select: { subject: true } });
  const listed = rows.map((r) => r.subject.slice(P.length)).sort();
  const all = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { subject: true, customFields: true } });
  const defs = await db.customField.findMany({ where: { key: SEATS } });
  const ruled = all.filter((r) => evaluateCriteria(c, { subject: r.subject, ...customSubject(parseValues(r.customFields), defs) })).map((r) => r.subject.slice(P.length)).sort();
  return { listed, ruled };
}

const f = `cf.${SEATS}`;

describe("number comparisons in request conditions", () => {
  it("compare as numbers in the list filter and the rules alike", async () => {
    expect(await both([{ field: f, operator: "gt", value: "12" }])).toEqual({ listed: ["half", "many"], ruled: ["half", "many"] });
    expect(await both([{ field: f, operator: "lte", value: "12" }])).toEqual({ listed: ["dozen", "few"], ruled: ["dozen", "few"] });
    expect(await both([{ field: f, operator: "between", value: ["100", "4"] }])).toEqual({ listed: ["dozen", "half"], ruled: ["dozen", "half"] });
    expect(await both([{ field: f, operator: "notBetween", value: ["4", "100"] }])).toEqual({ listed: ["few", "many", "none"], ruled: ["few", "many", "none"] });
  });

  it("find a number field's number with 'is', and keep the others out with 'is not'", async () => {
    expect((await both([{ field: f, operator: "is", value: ["12"] }])).listed).toEqual(["dozen"]);
    expect((await both([{ field: f, operator: "is", value: ["12.5", "3"] }])).listed).toEqual(["few", "half"]);
    expect((await both([{ field: f, operator: "isNot", value: ["12"] }])).listed).toEqual(["few", "half", "many"]);
    expect((await both([{ field: f, operator: "isEmpty" }])).listed).toEqual(["none"]);
  });

  it("join comparisons with the other conditions", async () => {
    expect(await both([{ field: f, operator: "gte", value: "12" }, { field: "subject", operator: "contains", value: "a" }])).toEqual({ listed: ["half", "many"], ruled: ["half", "many"] });
    expect(await both([{ field: f, operator: "lt", value: "4" }, { field: f, operator: "gt", value: "100" }], "any")).toEqual({ listed: ["few", "many"], ruled: ["few", "many"] });
  });
});
