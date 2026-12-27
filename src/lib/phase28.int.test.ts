import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { mayEditOwn, peopleInScope } from "@/lib/portal";
import type { PeopleScope } from "@/lib/portal-scope";
import { addReminder, sendDueReminders } from "@/lib/reminders";
import { createRequest } from "@/lib/requests/service";
import { SETTINGS } from "@/lib/settings";

const MARK = "@p28.int.test";
const P = "INTP28 ";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { toAddresses: { hasSome: [`me${MARK}`] } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("portal settings", () => {
  it("read the search modules from the form, including none", () => {
    const portal = SETTINGS.portal;
    expect(portal.parse({}).searchModules).toEqual(["announcements", "solutions", "templates", "requests"]);
    expect(portal.parse({ searchModules: ["", "solutions"] }).searchModules).toEqual(["solutions"]);
    expect(portal.parse({ searchModules: "" }).searchModules).toEqual([]);
    expect(mayEditOwn("incident", "INCIDENT")).toBe(true);
    expect(mayEditOwn("incident", "SERVICE_REQUEST")).toBe(false);
    expect(mayEditOwn("none", "INCIDENT")).toBe(false);
  });

  it("limit on-behalf and recipient choices to the scope", async () => {
    const dept = await db.department.create({ data: { name: `${P}Finance` } });
    const site = await db.site.findFirstOrThrow();
    const me = await db.user.create({ data: { email: `me${MARK}`, name: "P28 Me", departmentId: dept.id, siteId: site.id } });
    const colleague = await db.user.create({ data: { email: `col${MARK}`, name: "P28 Colleague", departmentId: dept.id } });
    const sameSite = await db.user.create({ data: { email: `site${MARK}`, name: "P28 Same site", siteId: site.id } });
    const ids = async (scope: PeopleScope) => {
      const where = peopleInScope(me, scope);
      return where ? (await db.user.findMany({ where: { AND: [where, { email: { endsWith: MARK } }] }, select: { id: true } })).map((u) => u.id).sort() : null;
    };
    expect(await ids("department")).toEqual([colleague.id]);
    expect(await ids("site")).toEqual([sameSite.id]);
    expect(await ids("all")).toEqual([colleague.id, sameSite.id].sort());
    expect(peopleInScope({ id: "x", departmentId: null, siteId: null, customerId: null }, "department")).toBeNull();

    // A requester's reminder links to the portal, not the console.
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}remind me`, requesterId: me.id }, { id: me.id, name: me.name, type: "user" });
    const rem = await addReminder(me.id, { note: "Check", remindAt: new Date(Date.now() + 120_000), emailBefore: 0 }, r.id);
    await sendDueReminders(new Date(Date.now() + 180_000));
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityType: "Reminder", entityId: rem.id } });
    expect(mail.textBody).toContain(`/portal/requests/${r.number}`);
  });
});
