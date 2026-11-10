// Phase 102: a template's requester view. A field the requester picks is kept; a field the
// template hides gets its default even if posted; only the fields the requester fills in are
// checked as required.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, RequestError, type Actor } from "@/lib/requests/service";

const MARK = "@p102.int.test";
const P = "INTP102 ";
let requester: Actor;
let categories: { id: string }[] = [];
let priorityId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P102 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
  categories = await db.category.findMany({ where: { isActive: true }, take: 2, orderBy: { name: "asc" }, select: { id: true } });
  priorityId = (await db.priority.findFirstOrThrow({ where: { isActive: true } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const portal = (templateId: string, fields: Record<string, unknown>, portalFields: string[]) =>
  createRequest({ kind: "INCIDENT", templateId, subject: `${P}Printer`, requesterId: requester.id!, ...fields }, requester, { source: "portal", portalFields });

describe("requester views", () => {
  it("keep the requester's pick, and a hidden field's default", async () => {
    expect(categories.length).toBe(2);
    const open = await db.requestTemplate.create({ data: { name: `${P}Open`, kind: "INCIDENT", defaults: { categoryId: categories[0].id } } });
    const picked = await portal(open.id, { categoryId: categories[1].id }, ["subject", "categoryId"]);
    expect(picked.categoryId).toBe(categories[1].id);

    const hidden = await db.requestTemplate.create({
      data: { name: `${P}Hidden`, kind: "INCIDENT", defaults: { categoryId: categories[0].id }, fieldConfig: { categoryId: { hidden: true, required: false } } },
    });
    const kept = await portal(hidden.id, { categoryId: categories[1].id }, ["subject", "categoryId"]);
    expect(kept.categoryId).toBe(categories[0].id);
  });

  it("drop a default sub category that does not fit the category picked", async () => {
    const sub = await db.subCategory.findFirstOrThrow({ where: { isActive: true, categoryId: categories[0].id } });
    const t = await db.requestTemplate.create({ data: { name: `${P}Chain`, kind: "INCIDENT", defaults: { categoryId: categories[0].id, subCategoryId: sub.id } } });
    const other = await portal(t.id, { categoryId: categories[1].id }, ["subject", "categoryId"]);
    expect(other.categoryId).toBe(categories[1].id);
    expect(other.subCategoryId).toBeNull();
    // The template's own category keeps its sub category.
    const same = await portal(t.id, {}, ["subject", "categoryId"]);
    expect(same.subCategoryId).toBe(sub.id);
  });

  it("check as required only the fields the requester fills in", async () => {
    const t = await db.requestTemplate.create({
      data: { name: `${P}Required`, kind: "INCIDENT", fieldConfig: { priorityId: { hidden: false, required: true }, description: { hidden: false, required: true } } },
    });
    // Neither field on the requester's form: nothing to fill in.
    await expect(portal(t.id, {}, ["subject"])).resolves.toBeTruthy();
    // Priority on the form and left empty: refused; filled in: taken.
    const refused = await portal(t.id, {}, ["subject", "priorityId"]).catch((e) => e);
    expect(refused).toBeInstanceOf(RequestError);
    expect(Object.keys((refused as RequestError).fieldErrors ?? {})).toEqual(["priorityId"]);
    const ok = await portal(t.id, { priorityId }, ["subject", "priorityId"]);
    expect(ok.priorityId).toBe(priorityId);
    // Without a requester view the usual form's rule stands: the description is checked.
    const usual = await createRequest({ kind: "INCIDENT", templateId: t.id, subject: `${P}Usual`, requesterId: requester.id! }, requester, { source: "portal" }).catch((e) => e);
    expect(Object.keys((usual as RequestError).fieldErrors ?? {})).toEqual(["description"]);
  });
});
