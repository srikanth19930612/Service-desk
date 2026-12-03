// Phase 300: what is still with a person, for their page in Setup > Users: their open work and the
// setup that still names them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, type Actor } from "@/lib/requests/service";
import { workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p300.int.test";
const P = "INTP300 ";
let actor: Actor;
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: P } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.orgRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P300 Requester" } })).id;
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P300 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("work still with a person", () => {
  it("counts their open work and lists the setup that names them", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P300 Tech", userType: "TECHNICIAN" } });
    // Two requests assigned to them, one of them closed since; a task; an approval waiting on them.
    const open = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId, technicianId: tech.id } as never, actor, { source: "console" });
    const closed = await createRequest({ kind: "INCIDENT", subject: `${P}Old printer`, requesterId, technicianId: tech.id } as never, actor, { source: "console" });
    const completed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED" } });
    await db.request.update({ where: { id: closed.id }, data: { statusId: completed.id, technicianId: tech.id } });
    await db.request.update({ where: { id: open.id }, data: { technicianId: tech.id } });
    await db.requestTask.create({ data: { requestId: open.id, title: `${P}Check toner`, ownerId: tech.id } });
    await db.approvalStage.create({ data: { requestId: open.id, stage: 1, isActive: true, approvals: { create: { approverId: tech.id } } } });

    const sla = await db.sla.create({ data: { name: `${P}SLA`, kind: "INCIDENT", resolutionMinutes: 60, isActive: false, escalations: { create: [{ kind: "RESOLUTION", level: 1, offsetMinutes: 0, reassignToId: tech.id }] } } });
    const rule = await db.businessRule.create({ data: { name: `${P}Rule`, isActive: false, onCreate: true, criteria: { match: "all", conditions: [] }, actions: [{ type: "set", field: "technicianId", value: tech.id }] } });
    const approval = await db.customAction.create({ data: { name: `${P}Approve`, kind: "APPROVAL", isActive: false, config: { approverIds: [tech.id], rule: "anyone" } } });
    await db.customAction.create({ data: { name: `${P}Unrelated`, kind: "APPROVAL", isActive: false, config: { approverIds: [actor.id!], rule: "anyone" } } });
    const category = await db.category.create({ data: { name: `${P}Printers`, defaultTechnicianId: tech.id } });
    const role = await db.orgRole.create({ data: { name: `${P}Floor lead`, level: "SITE", holders: { create: { scopeId: "site-x", userId: tech.id } } } });
    await db.user.update({ where: { id: tech.id }, data: { isActive: false } });

    const work = await workWithPerson(tech.id, { technician: true });
    expect(Object.fromEntries(work.open.map((w) => [w.key, w.count]))).toEqual({ requests: 1, tasks: 1, approvals: 1 });
    expect(work.open.find((w) => w.key === "requests")?.href).toBe(`/requests?view=open&technician=${tech.id}`);
    expect(Object.fromEntries(work.namedIn.map((n) => [n.key, n.items]))).toEqual({
      slas: [{ name: `${P}SLA`, href: `/admin/slas/${sla.id}` }],
      rules: [{ name: `${P}Rule`, href: `/admin/business-rules/${rule.id}` }],
      actions: [{ name: `${P}Approve`, href: `/admin/custom-actions/${approval.id}` }],
      categories: [{ name: `${P}Printers`, href: `/admin/categories/${category.id}` }],
      roles: [{ name: `${P}Floor lead`, href: `/admin/org-roles/${role.id}` }],
    });
  });

  it("shows a requester only the approvals waiting on them, and nothing for someone with nothing", async () => {
    const manager = await db.user.create({ data: { email: `manager${MARK}`, name: "P300 Manager" } });
    expect(await workWithPerson(manager.id, { technician: false })).toEqual({ open: [], namedIn: [] });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Laptop`, requesterId } as never, actor, { source: "console" });
    await db.approvalStage.create({ data: { requestId: r.id, stage: 1, isActive: true, approvals: { create: { approverId: manager.id } } } });
    // Phase 314 adds the approvals themselves (items).
    expect((await workWithPerson(manager.id, { technician: false })).open).toMatchObject([{ key: "approvals", label: "Approvals waiting on them", count: 1 }]);
  });
});
