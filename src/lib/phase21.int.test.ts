import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceStage, createChange, setStatus } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { holdersFor, ORG_SCOPE, scopeOf } from "@/lib/org-roles";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p21.int.test";
const P = "INTP21 ";
let owner: { id: string; name: string; type: "user" };
let head: string;
let ceo: string;
let requesterId: string;
let departmentId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { title: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.orgRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (k: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => (await db.user.create({ data: { email: `${k}${MARK}`, name: `P21 ${k}`, userType } })).id;
  const o = await mk("owner");
  owner = { id: o, name: "P21 owner", type: "user" };
  head = await mk("head", "REQUESTER");
  ceo = await mk("ceo", "REQUESTER");
  departmentId = (await db.department.create({ data: { name: `${P}Finance` } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P21 Requester", departmentId } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("organization roles", () => {
  it("find the holder for the request's own scope and become template approvers", async () => {
    expect(scopeOf("ORGANIZATION", { siteId: null, departmentId: null, groupId: null })).toBe(ORG_SCOPE);
    expect(scopeOf("DEPARTMENT", { siteId: "s", departmentId: null, groupId: null })).toBeNull();
    const deptRole = await db.orgRole.create({ data: { name: `${P}Finance head`, level: "DEPARTMENT", holders: { create: { scopeId: departmentId, userId: head } } } });
    const ceoRole = await db.orgRole.create({ data: { name: `${P}Chief`, level: "ORGANIZATION", holders: { create: { scopeId: ORG_SCOPE, userId: ceo } } } });
    expect(await holdersFor(db, [deptRole.id, ceoRole.id], { siteId: null, departmentId, groupId: null })).toEqual({ [deptRole.id]: head, [ceoRole.id]: ceo });
    expect(await holdersFor(db, [deptRole.id], { siteId: null, departmentId: null, groupId: null })).toEqual({});

    const template = await db.requestTemplate.create({
      data: {
        name: `${P}Laptop`,
        kind: "SERVICE_REQUEST",
        approvalConfig: [{ approvers: [{ type: "org_role", roleId: deptRole.id }] }, { approvers: [{ type: "org_role", roleId: ceoRole.id }] }],
      },
    });
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}New laptop`, requesterId, templateId: template.id }, owner);
    const stages = await db.approvalStage.findMany({ where: { requestId: r.id }, orderBy: { stage: "asc" }, include: { approvals: true } });
    expect(stages.map((s) => s.approvals.map((a) => a.approverId))).toEqual([[head], [ceo]]);
  });
});

describe("closure rules for changes", () => {
  it("need a closure code before completing when switched on", async () => {
    const before = await getSetting("itsm");
    await saveSetting("itsm", { ...before, changeRequireClosureCode: true });
    try {
      const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
      const { change } = await createChange({ title: `${P}Rotate keys`, workflowId: standard, ownerId: owner.id }, owner, { canChooseWorkflow: true });
      await advanceStage(change.id, null, owner);
      await advanceStage(change.id, null, owner);
      const completed = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "close.completed" } } });
      await expect(setStatus(change.id, completed.id, null, owner)).rejects.toThrow(/closure code/);
      const code = await db.changeClosureCode.findFirstOrThrow();
      await db.change.update({ where: { id: change.id }, data: { closureCodeId: code.id } });
      await setStatus(change.id, completed.id, null, owner);
      expect((await db.change.findUniqueOrThrow({ where: { id: change.id } })).completedAt).not.toBeNull();
    } finally {
      await saveSetting("itsm", before);
    }
  });
});
