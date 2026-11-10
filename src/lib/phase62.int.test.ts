// Phase 62: service request resources, restarting approval, missing approvers, list views.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { MODULES } from "@/lib/permissions";
import { raiseCancelFlag } from "@/lib/requests/cancel-flags";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { updateResources } from "@/lib/requests/resources";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { decideApproval, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p62.int.test";
const P = "INTP62 ";
const EVENTS = ["approval.requested.approver", "approval.missing"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let originalApprovals: Awaited<ReturnType<typeof getSetting<"approvals">>>;
let templateId = "";

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const QUESTIONS = [
  { id: "model", label: "Model", type: "SELECT", required: true, options: ["Small", "Large"] },
  { id: "notes", label: "Notes", type: "TEXT", required: false },
];
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(`q_${k}`, v);
  return f;
};
const mails = (who: string, event: string, requestId: string) =>
  db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` }, entityId: requestId } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.orgRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  originalApprovals = await getSetting("approvals");
  for (const name of ["requester", "tech", "approver", "picked"]) people[name] = { id: "", name: `P62 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  templateId = (
    await db.requestTemplate.create({ data: { name: `${P}Laptop`, kind: "SERVICE_REQUEST", questions: QUESTIONS, approvalConfig: [{ approvers: [{ type: "user", userId: people.approver.id }] }] } })
  ).id;
  for (const event of EVENTS) {
    const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "{{request.link}}", ...(event === "approval.missing" ? { recipients: [people.picked.id] } : {}) };
    await db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
  }
});

afterAll(async () => {
  await saveSetting("approvals", originalApprovals);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const raise = (subject: string, template = templateId) =>
  createRequest(
    { kind: "SERVICE_REQUEST", templateId: template, subject: `${P}${subject}`, requesterId: people.requester.id, technicianId: people.tech.id },
    actorOf(people.tech),
    { source: "console", answers: [{ id: "model", label: "Model", value: "Small" }] },
  );

describe("resources", () => {
  it("change with validation and history, and leave approval alone with the setting off", async () => {
    await saveSetting("approvals", { ...originalApprovals, restartOnResourceUpdate: false });
    const r = await raise("Keeps its approval");
    const stage = await db.approvalStage.findFirstOrThrow({ where: { requestId: r.id } });
    await expect(updateResources(r.id, form({ model: "Huge" }), actorOf(people.tech))).rejects.toThrow(/highlighted/);
    await expect(updateResources(r.id, form({ notes: "x" }), actorOf(people.tech))).rejects.toThrow(/highlighted/);
    expect(await updateResources(r.id, form({ model: "Small" }), actorOf(people.tech))).toEqual({ changed: 0, restarted: false });
    expect(await updateResources(r.id, form({ model: "Large", notes: "Dock too" }), actorOf(people.tech))).toEqual({ changed: 2, restarted: false });
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.answers).toEqual([
      { id: "model", label: "Model", value: "Large" },
      { id: "notes", label: "Notes", value: "Dock too" },
    ]);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.resources_updated" } })).toBe(1);
    expect((await db.approvalStage.findFirstOrThrow({ where: { requestId: r.id } })).id).toBe(stage.id);
  });

  it("restart the template's approvals when the setting is on", async () => {
    await saveSetting("approvals", { ...originalApprovals, restartOnResourceUpdate: true });
    const r = await raise("Asks again");
    const first = await db.approvalStage.findFirstOrThrow({ where: { requestId: r.id } });
    expect(await mails("approver", "approval.requested.approver", r.id)).toBe(1);
    expect(await updateResources(r.id, form({ model: "Large" }), actorOf(people.tech))).toEqual({ changed: 1, restarted: true });
    const stages = await db.approvalStage.findMany({ where: { requestId: r.id } });
    expect(stages).toHaveLength(1);
    expect(stages[0].id).not.toBe(first.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).approvalStatus).toBe("PENDING");
    expect(await mails("approver", "approval.requested.approver", r.id)).toBe(2);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "approval.restarted" } })).toBe(1);
  });
});

describe("restart limits", () => {
  it("leave approvals asked by hand alone, and add approval tasks once when approved again", async () => {
    await saveSetting("approvals", { ...originalApprovals, restartOnResourceUpdate: true });
    const manual = await db.requestTemplate.create({ data: { name: `${P}No template approvals`, kind: "SERVICE_REQUEST", questions: QUESTIONS } });
    const r = await raise("Asked by hand", manual.id);
    await submitForApproval(r.id, [[people.approver.id]], actorOf(people.tech));
    const stage = await db.approvalStage.findFirstOrThrow({ where: { requestId: r.id } });
    expect(await updateResources(r.id, form({ model: "Large" }), actorOf(people.tech))).toEqual({ changed: 1, restarted: false });
    expect((await db.approvalStage.findFirstOrThrow({ where: { requestId: r.id } })).id).toBe(stage.id);

    const withTasks = await db.requestTemplate.create({
      data: {
        name: `${P}With approval tasks`,
        kind: "SERVICE_REQUEST",
        questions: QUESTIONS,
        approvalConfig: [{ approvers: [{ type: "user", userId: people.approver.id }] }],
        taskTemplates: [{ title: "Order the laptop", trigger: "approval" }],
      },
    });
    const t = await raise("Approved twice", withTasks.id);
    const approve = async () => {
      const a = await db.approval.findFirstOrThrow({ where: { stage: { requestId: t.id }, status: "PENDING" } });
      await decideApproval(a.id, "APPROVED", null, actorOf(people.approver));
    };
    await approve();
    expect(await db.requestTask.count({ where: { requestId: t.id } })).toBe(1);
    const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    await updateRequest(t.id, { statusId: open.id }, actorOf(people.tech), { freeMove: true });
    expect((await updateResources(t.id, form({ model: "Large" }), actorOf(people.tech))).restarted).toBe(true);
    await approve();
    expect(await db.requestTask.count({ where: { requestId: t.id } })).toBe(1);
  });
});

describe("missing approvers", () => {
  it("tell the request's technician and the technicians picked on the rule", async () => {
    const empty = await db.orgRole.create({ data: { name: `${P}Nobody holds this`, level: "ORGANIZATION" } });
    const t = await db.requestTemplate.create({ data: { name: `${P}Needs a role`, kind: "SERVICE_REQUEST", approvalConfig: [{ approvers: [{ type: "org_role", roleId: empty.id }] }] } });
    const r = await raise("No approver", t.id);
    expect(await mails("tech", "approval.missing", r.id)).toBe(1);
    expect(await mails("picked", "approval.missing", r.id)).toBe(1);
  });
});

describe("list views", () => {
  it("list requests with a cancel flag", async () => {
    const r = await raise("Flagged");
    await raiseCancelFlag(r.id, "No longer needed", actorOf(people.requester));
    const admin = { id: people.tech.id, email: "", name: "", userType: "TECHNICIAN" as const, siteId: null, groupIds: [], siteIds: [], grants: Object.keys(MODULES).map((module) => ({ module, action: "view", scope: "ALL" as const })) };
    const where = buildListWhere(admin, parseListParams({ view: "cancel_flag" }))!;
    const ids = (await db.request.findMany({ where, select: { id: true } })).map((x) => x.id);
    expect(ids).toContain(r.id);
  });
});
