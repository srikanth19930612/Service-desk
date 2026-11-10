import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractState, saveContract, sendContractReminders } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { MODULES } from "@/lib/permissions";
import { linkToProject } from "@/lib/projects/links";
import { actualDates, saveProject } from "@/lib/projects/service";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p26.int.test";
const P = "INTP26 ";
let tech: { id: string; name: string; type: "user" };
let requesterId: string;
const all = (id: string) => ({ id, email: "", name: "", userType: "TECHNICIAN" as const, siteId: null, groupIds: [], siteIds: [], grants: Object.keys(MODULES).flatMap((module) => (["view", "edit", "create"] as const).map((action) => ({ module, action, scope: "ALL" as const }))) });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
  await db.contract.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.contract.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P26 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P26 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("projects", () => {
  it("fill in actual start and end as the status moves, and link requests", async () => {
    const now = new Date("2026-10-18T10:00:00Z");
    const open = { systemKey: "open", statusType: "PENDING" as const };
    const active = { systemKey: "in_progress", statusType: "PENDING" as const };
    const closed = { systemKey: "closed", statusType: "COMPLETED" as const };
    expect(actualDates(null, open, now)).toEqual({ actualStart: null, actualEnd: null });
    expect(actualDates({ status: open, actualStart: null, actualEnd: null }, active, now)).toEqual({ actualStart: now, actualEnd: null });
    const started = new Date("2026-10-01T00:00:00Z");
    expect(actualDates({ status: active, actualStart: started, actualEnd: null }, closed, now)).toEqual({ actualStart: started, actualEnd: now });
    // Reopening keeps the actual end unless the project clears it (Phase 147 settings).
    expect(actualDates({ status: closed, actualStart: started, actualEnd: now }, active, now)).toEqual({ actualStart: started, actualEnd: now });
    expect(actualDates({ status: closed, actualStart: started, actualEnd: now }, active, now, true)).toEqual({ actualStart: started, actualEnd: null });

    const p = await saveProject(null, { title: `${P}Network refresh`, code: "NET-26", estimatedCost: 5000, statusId: "pstatus_in_progress" }, tech);
    expect(p).toMatchObject({ code: "NET-26" });
    expect(p.actualStart).not.toBeNull();
    const done = await saveProject(p.id, { title: `${P}Network refresh`, code: "NET-26", estimatedCost: 5000, statusId: "pstatus_closed" }, tech);
    expect(done.actualEnd).not.toBeNull();

    const r = await createRequest({ kind: "INCIDENT", subject: `${P}linked`, requesterId }, tech);
    await linkToProject(p.id, "request", r.number, all(tech.id));
    await linkToProject(p.id, "request", r.number, all(tech.id));
    expect(await db.projectRequest.count({ where: { projectId: p.id } })).toBe(1);
    await expect(linkToProject(p.id, "change", 99_999_999, all(tech.id))).rejects.toThrow(/No change/);
  });
});

describe("contracts", () => {
  it("can run without an end date, belong to a parent and cover sites", async () => {
    expect(contractState({ isDraft: false, startDate: new Date("2026-01-01"), endDate: null, notifyDaysBefore: 30, canceledAt: null })).toBe("ACTIVE");
    const site = await db.site.findFirstOrThrow();
    const parent = await saveContract(null, { name: `${P}Master agreement`, startDate: new Date("2026-01-01"), endDate: null, supportDetails: "24x7 phone support" }, tech, { siteIds: [site.id] });
    expect(parent.endDate).toBeNull();
    expect(await db.contractSite.count({ where: { contractId: parent.id } })).toBe(1);
    const child = await saveContract(null, { name: `${P}Laptop care`, startDate: new Date("2026-01-01"), endDate: new Date(Date.now() + 5 * 86_400_000), parentId: parent.id }, tech);
    expect(child.parentId).toBe(parent.id);
    await expect(saveContract(parent.id, { name: `${P}Master agreement`, startDate: new Date("2026-01-01"), endDate: null, parentId: child.id }, tech)).rejects.toThrow(/part of itself/);
    // The indefinite one never gets a reminder; the child does.
    await sendContractReminders();
    expect((await db.contract.findUniqueOrThrow({ where: { id: parent.id } })).remindedForEnd).toBeNull();
  });
});
