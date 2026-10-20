import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveContract } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { runDueMaintenance, saveSchedule } from "@/lib/maintenance/service";
import { formatMoney } from "@/lib/money";
import { saveProject } from "@/lib/projects/service";
import { savePurchase } from "@/lib/purchases/service";
import { addReminder, sendDueReminders } from "@/lib/reminders";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { addComment, createRequest } from "@/lib/requests/service";
import { createSolution, updateSolution } from "@/lib/solutions/service";
import { applyUserImport, validateUserImport } from "@/lib/users/import";
import type { CurrentUser } from "@/lib/auth/user-context";

const MARK = "@p19.int.test";
const P = "INTP19 ";
let tech: { id: string; name: string; type: "user" };
let requesterId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { toAddresses: { hasSome: [`tech${MARK}`] } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: { startsWith: P } } });
  await db.activity.deleteMany({ where: { title: { startsWith: P } } });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
  await db.contract.deleteMany({ where: { name: { startsWith: P } } });
  await db.purchaseOrder.deleteMany({ where: { title: { startsWith: P } } });
  await db.solution.deleteMany({ where: { title: { startsWith: P } } });
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp19" } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P19 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P19 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("maintenance tasks", () => {
  it("raise an activity for the technician, and need an owner", async () => {
    const base = { kind: "TASK" as const, subject: `${P}Rotate backup tapes`, requesterId, startsAt: new Date(Date.now() - 86_400_000), recurrence: "WEEKLY" as const, interval: 1, timeZone: "UTC" };
    await expect(saveSchedule(null, { ...base, name: `${P}No owner` }, tech.id)).rejects.toThrow(/technician or a group/);
    const s = await saveSchedule(null, { ...base, name: `${P}Tapes`, technicianId: tech.id }, tech.id);
    await db.maintenanceSchedule.update({ where: { id: s.id }, data: { nextRunAt: new Date(Date.now() - 60_000) } });
    await runDueMaintenance();
    const a = await db.activity.findFirstOrThrow({ where: { title: `${P}Rotate backup tapes` } });
    expect(a).toMatchObject({ ownerId: tech.id, status: "OPEN" });
    expect(a.dueAt).not.toBeNull();
  });
});

describe("awaiting update", () => {
  it("is set when the requester writes and cleared when a technician replies", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}waiting`, requesterId, technicianId: tech.id }, tech);
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Any news?" }, { id: requesterId, name: "P19 Requester", type: "user" });
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).awaitingSince).not.toBeNull();
    const u: CurrentUser = { id: tech.id, email: "x", name: "x", userType: "TECHNICIAN", siteId: null, groupIds: [], siteIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }] };
    const inView = async () => (await db.request.count({ where: { AND: [buildListWhere(u, parseListParams({ view: "awaiting" }))!, { id: r.id }] } })) > 0;
    expect(await inView()).toBe(true);
    await addComment(r.id, { kind: "NOTE", body: "Checking" }, tech);
    expect(await inView()).toBe(true);
    await addComment(r.id, { kind: "REPLY", body: "On it." }, tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).awaitingSince).toBeNull();
    expect(await inView()).toBe(false);
  });
});

describe("additional fields on more records", () => {
  it("are kept on projects, contracts, purchase orders and solutions", async () => {
    for (const mod of ["PROJECT", "CONTRACT", "PURCHASE", "SOLUTION"] as const) {
      await db.recordField.create({ data: { module: mod, key: `intp19_${mod.toLowerCase()}`, label: `${P}${mod}`, type: "TEXT", required: mod === "PROJECT" } });
    }
    await expect(saveProject(null, { title: `${P}Move` }, tech, { custom: {} })).rejects.toThrow(/highlighted/);
    const p = await saveProject(null, { title: `${P}Move` }, tech, { custom: { intp19_project: "Finance" } });
    expect(p.customFields).toEqual({ intp19_project: "Finance" });
    const c = await saveContract(null, { name: `${P}Lease`, startDate: new Date("2026-01-01"), endDate: new Date("2027-01-01") }, tech, { custom: { intp19_contract: "C-77" } });
    expect(c.customFields).toEqual({ intp19_contract: "C-77" });
    const po = await savePurchase(null, { title: `${P}Mice`, lines: [{ description: "Mouse", quantity: 2, unitPrice: 10 }] }, tech, { custom: { intp19_purchase: "Q4" } });
    expect(po.customFields).toEqual({ intp19_purchase: "Q4" });
    // Without the form, values stay as they were.
    const po2 = await savePurchase(po.id, { title: `${P}Mice`, lines: [{ description: "Mouse", quantity: 3, unitPrice: 10 }] }, tech);
    expect(po2.customFields).toEqual({ intp19_purchase: "Q4" });
    const s = await createSolution({ title: `${P}Fix`, content: "Steps" }, tech, { submit: true, canApprove: true, custom: { intp19_solution: "v1" } });
    // On a published article the field changes at once, like the review date.
    await updateSolution(s.id, { title: `${P}Fix`, content: "Steps" }, tech, { canApprove: false, custom: { intp19_solution: "v2" } });
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).customFields).toEqual({ intp19_solution: "v2" });
  });
});

describe("problem reminders", () => {
  it("email the person with a link to the problem", async () => {
    const problem = await db.problem.create({ data: { title: `${P}Slow VPN`, number: 900000 + Math.floor(Math.random() * 99999) } });
    const rem = await addReminder(tech.id, { note: "Check the VPN logs", remindAt: new Date(Date.now() + 120_000), emailBefore: 0 }, null, problem.id);
    await sendDueReminders(new Date(Date.now() + 180_000));
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityType: "Reminder", entityId: rem.id } });
    expect(mail.textBody).toContain(`/problems/${problem.number}`);
    expect(mail.textBody).toContain(`${P}Slow VPN`);
  });
});

describe("user import", () => {
  it("checks every row, then adds and updates people by email", async () => {
    const group = await db.technicianGroup.create({ data: { name: `${P}Desk` } });
    const bad = await validateUserImport(`name,email,type,roles\nNo Email,,requester,\nTech Without Role,t1${MARK},technician,\nX,x${MARK},robot,`);
    expect(bad.rows.map((r) => r.errors.length > 0)).toEqual([true, true, true]);
    expect(bad.rows[1].errors.join(" ")).toMatch(/at least one role/);

    const csv = `name,email,type,roles,groups,job title\nP19 New Tech,newtech${MARK},technician,Technician,${P}Desk,Engineer\nP19 New Req,newreq${MARK},,,,\n,req${MARK},,,,Manager`;
    const ok = await validateUserImport(csv);
    expect(ok.rows.every((r) => r.errors.length === 0)).toBe(true);
    expect(await applyUserImport(ok.rows, tech.id, { invite: false })).toEqual({ created: 2, updated: 1 });
    const t = await db.user.findUniqueOrThrow({ where: { email: `newtech${MARK}` }, include: { roles: { include: { role: true } }, technicianGroups: true } });
    expect(t).toMatchObject({ userType: "TECHNICIAN", jobTitle: "Engineer" });
    expect(t.roles.map((r) => r.role.name)).toEqual(["Technician"]);
    expect(t.technicianGroups.map((g) => g.groupId)).toEqual([group.id]);
    const updated = await db.user.findUniqueOrThrow({ where: { email: `req${MARK}` } });
    expect(updated).toMatchObject({ name: "P19 Requester", jobTitle: "Manager" });
  });
});

describe("money", () => {
  it("formats amounts in the chosen currency", () => {
    expect(formatMoney(123456.5, "INR")).toBe("₹1,23,456.50");
    expect(formatMoney("1234", "USD")).toBe("$1,234.00");
    expect(formatMoney(null, "USD")).toBe("—");
  });
});
