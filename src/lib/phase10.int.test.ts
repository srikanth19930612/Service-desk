import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { generateNow, runsBetween, saveSchedule } from "@/lib/maintenance/service";
import { listTasks } from "@/lib/my-tasks";
import { createProblem } from "@/lib/problems/service";
import { addChecklistFromTemplate, addTaskFromTemplate, parseItems, removeChecklist, setChecklistItem } from "@/lib/requests/checklists";
import { convertRequestKind, duplicateRequest, forwardRequest } from "@/lib/requests/request-tools";
import { addComment, createRequest, type Actor } from "@/lib/requests/service";
import { addReminder, deleteReminder, ReminderSchema, sendDueReminders } from "@/lib/reminders";
import { deleteView, listSavedViews, saveView, viewHref } from "@/lib/saved-views";
import { getSetting } from "@/lib/settings";
import { resolveItemNames, setTemplateItems } from "@/lib/checklist-items";

const MARK = "@p10.int.test";
let requesterId: string;
let techId: string;
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { toAddresses: { has: `outsider${MARK}` } }, { toAddresses: { has: `tech${MARK}` } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: "P10 " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: "INTP10 " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: schedules.map((m) => m.id) } } });
  await db.maintenanceSchedule.deleteMany({ where: { id: { in: schedules.map((m) => m.id) } } });
  await db.checklistTemplate.deleteMany({ where: { name: { startsWith: "INTP10 " } } });
  await db.checklistItemDef.deleteMany({ where: { name: { startsWith: "INTP10 " } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: "INTP10 " } } });
  await db.problemTemplate.deleteMany({ where: { name: { startsWith: "INTP10 " } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P10 Requester" } })).id;
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P10 Tech", userType: "TECHNICIAN" } });
  techId = tech.id;
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("request tools", () => {
  it("duplicates details but not conversation, and links the two", async () => {
    const high = await db.priority.findUniqueOrThrow({ where: { name: "High" } });
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 printer jam", description: "Tray 2", requesterId, priorityId: high.id, customFields: {} }, actor, { source: "console" });
    await addComment(r.id, { kind: "NOTE", body: "internal detail" }, actor);
    const copy = await duplicateRequest(r.id, actor);
    expect(copy.number).not.toBe(r.number);
    expect(copy).toMatchObject({ subject: "P10 printer jam", description: "Tray 2", priorityId: high.id, requesterId });
    expect(await db.requestComment.count({ where: { requestId: copy.id } })).toBe(0);
    expect(await db.requestLink.count({ where: { fromId: copy.id, toId: r.id } })).toBe(1);
    const hist = await db.auditLog.findFirst({ where: { entityId: r.id, action: "request.duplicated" } });
    expect(hist).not.toBeNull();
  });

  it("converts between incident and service request, recording both references", async () => {
    const settings = await getSetting("requests");
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 convert me", requesterId }, actor, { source: "console" });
    const converted = await convertRequestKind(r.id, actor);
    expect(converted.kind).toBe("SERVICE_REQUEST");
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "request.converted" } });
    expect(log.changes).toMatchObject({ from: `${settings.incidentPrefix}${r.number}`, to: `${settings.servicePrefix}${r.number}` });
    expect((await convertRequestKind(r.id, actor)).kind).toBe("INCIDENT");
  });

  it("forwards only the public conversation and notes it internally", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 forward me", description: "Visible description", requesterId }, actor, { source: "console" });
    await addComment(r.id, { kind: "NOTE", body: "SECRET internal note" }, actor);
    await addComment(r.id, { kind: "REPLY", body: "Public reply text" }, actor);
    await expect(forwardRequest(r.id, { to: ["not-an-address"] }, actor)).rejects.toThrow(/addresses/);
    await forwardRequest(r.id, { to: [`outsider${MARK}`], note: "FYI" }, actor);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { toAddresses: { has: `outsider${MARK}` } } });
    expect(mail.textBody).toContain("Visible description");
    expect(mail.textBody).toContain("Public reply text");
    expect(mail.textBody).not.toContain("SECRET");
    const note = await db.requestComment.findFirstOrThrow({ where: { requestId: r.id, body: { startsWith: "Forwarded to" } } });
    expect(note).toMatchObject({ kind: "NOTE", isPublic: false });
  });
});

describe("checklists and task templates", () => {
  it("copies a checklist template, ticks items with who and when, and records history", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 onboarding", requesterId }, actor, { source: "console" });
    const t = await db.checklistTemplate.create({ data: { name: "INTP10 Laptop setup" } });
    await setTemplateItems(t.id, await resolveItemNames(["INTP10 Image disk", "INTP10 Install VPN"]));
    const c = await addChecklistFromTemplate(r.id, t.id, actor);
    await setChecklistItem(r.id, c.id, 1, true, actor);
    await setChecklistItem(r.id, c.id, 1, true, actor); // no-op the second time
    let items = parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items);
    expect(items.map((i) => i.done)).toEqual([false, true]);
    expect(items[1].doneBy).toBe("P10 Tech");
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "checklist.done" } })).toBe(1);
    await setChecklistItem(r.id, c.id, 1, false, actor);
    items = parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items);
    expect(items[1]).toMatchObject({ done: false, doneBy: null });
    await expect(setChecklistItem(r.id, c.id, 5, true, actor)).rejects.toThrow(/no longer exists/);

    // Editing the template later does not change checklists already on requests.
    await setTemplateItems(t.id, await resolveItemNames(["INTP10 Changed"]));
    await db.checklistTemplate.update({ where: { id: t.id }, data: { isActive: false } });
    expect(parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items)).toHaveLength(2);
    await expect(addChecklistFromTemplate(r.id, t.id, actor)).rejects.toThrow(/no longer available/);

    await removeChecklist(r.id, c.id, actor);
    expect(await db.requestChecklist.count({ where: { requestId: r.id } })).toBe(0);
  });

  it("adds a task from a template with its due date counted from now", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 task template", requesterId }, actor, { source: "console" });
    const t = await db.taskTemplate.create({ data: { name: "INTP10 Call back", title: "Call the requester back", dueInHours: 4 } });
    const before = Date.now();
    await addTaskFromTemplate(r.id, t.id, actor);
    const task = await db.requestTask.findFirstOrThrow({ where: { requestId: r.id } });
    expect(task.title).toBe("Call the requester back");
    const due = task.dueAt!.getTime() - before;
    expect(due).toBeGreaterThanOrEqual(4 * 3_600_000 - 1000);
    expect(due).toBeLessThan(4 * 3_600_000 + 60_000);
  });
});

describe("reminders", () => {
  it("rejects past times and sends each due reminder exactly once, to its owner", async () => {
    expect(ReminderSchema.safeParse({ note: "x", remindAt: "2001-01-01T09:00" }).success).toBe(false);
    const r = await createRequest({ kind: "INCIDENT", subject: "P10 remind me", requesterId }, actor, { source: "console" });
    const later = new Date(Date.now() + 3_600_000);
    const due = await addReminder(techId, { note: "Call the vendor", remindAt: later, emailBefore: 0 }, r.id);
    const kept = await addReminder(techId, { note: "Not yet", remindAt: new Date(Date.now() + 7_200_000) });

    expect(await deleteReminder(requesterId, due.id)).toBe(false); // not theirs
    const at = new Date(later.getTime() + 1000);
    const [a, b] = await Promise.all([sendDueReminders(at), sendDueReminders(at)]);
    expect(a.reminders + b.reminders).toBe(1);
    expect((await sendDueReminders(at)).reminders).toBe(0);

    const mails = await db.emailMessage.findMany({ where: { entityType: "Reminder", entityId: due.id } });
    expect(mails).toHaveLength(1);
    expect(mails[0].toAddresses).toEqual([`tech${MARK}`]);
    expect(mails[0].textBody).toContain(`/requests/${r.number}`);
    const notice = await db.notification.findFirstOrThrow({ where: { userId: techId, entityType: "Reminder" } });
    expect(notice.link).toBe(`/requests/${r.number}`);
    expect(await db.reminder.findUniqueOrThrow({ where: { id: kept.id } })).toMatchObject({ sentAt: null });
    expect(await deleteReminder(techId, kept.id)).toBe(true);
  });
});

describe("tasks across modules", () => {
  it("lists only tasks on records the person can see, open ones by default", async () => {
    const other = await db.user.create({ data: { email: `other${MARK}`, name: "P10 Other", userType: "TECHNICIAN" } });
    const otherActor: Actor = { id: other.id, name: other.name, type: "user" };
    const mine = await createRequest({ kind: "INCIDENT", subject: "P10 mine", requesterId, technicianId: techId }, actor, { source: "console" });
    const theirs = await createRequest({ kind: "INCIDENT", subject: "P10 theirs", requesterId, technicianId: other.id }, otherActor, { source: "console" });
    await db.requestTask.createMany({
      data: [
        { requestId: mine.id, title: "P10 visible open", ownerId: techId, dueAt: new Date(Date.now() - 60_000) },
        { requestId: mine.id, title: "P10 visible done", ownerId: techId, status: "COMPLETED" },
        { requestId: theirs.id, title: "P10 hidden", ownerId: techId },
      ],
    });
    const asTech = (scope: "ALL" | "OWN"): CurrentUser => ({
      id: techId, email: `tech${MARK}`, name: "P10 Tech", userType: "TECHNICIAN", siteId: null, groupIds: [], siteIds: [],
      grants: [{ module: "requests", action: "view", scope }],
    });
    const titles = async (u: CurrentUser, open: boolean) => (await listTasks(u, { who: "mine", open })).rows.map((r) => r.title).filter((t) => t.startsWith("P10 "));

    expect(await titles(asTech("OWN"), true)).toEqual(["P10 visible open"]);
    expect((await titles(asTech("OWN"), false)).sort()).toEqual(["P10 visible done", "P10 visible open"]);
    expect((await titles(asTech("ALL"), true)).sort()).toEqual(["P10 hidden", "P10 visible open"]);
    const open = (await listTasks(asTech("OWN"), { who: "mine", open: true })).rows.find((r) => r.title === "P10 visible open");
    expect(open).toMatchObject({ overdue: true, module: "Request", href: `/requests/${mine.number}?tab=tasks` });
  });
});

describe("problem templates", () => {
  it("records the template and adds its tasks; an inactive template is refused", async () => {
    const t = await db.problemTemplate.create({ data: { name: "INTP10 Outage review", tasks: [{ title: "Collect logs" }, { title: "Write timeline" }, { nope: 1 }] } });
    const p = await createProblem({ title: "P10 from template" }, actor, { templateId: t.id });
    expect(p.templateId).toBe(t.id);
    const tasks = await db.workTask.findMany({ where: { problemId: p.id }, orderBy: { sortOrder: "asc" } });
    expect(tasks.map((x) => x.title)).toEqual(["Collect logs", "Write timeline"]);
    await db.problemTemplate.update({ where: { id: t.id }, data: { isActive: false } });
    await expect(createProblem({ title: "P10 refused" }, actor, { templateId: t.id })).rejects.toThrow(/no longer available/);
  });
});

describe("maintenance calendar and generate now", () => {
  it("lists runs in a range and raises one record on a double click without moving the next run", async () => {
    const t = { startsAt: new Date("2026-10-19T03:30:00Z"), recurrence: "WEEKLY" as const, interval: 1, weekdays: [1, 4], until: null, timeZone: "UTC" };
    expect(runsBetween(t, new Date("2026-10-19T00:00:00Z"), new Date("2026-11-02T00:00:00Z")).map((d) => d.toISOString())).toEqual([
      "2026-10-19T03:30:00.000Z",
      "2026-10-22T03:30:00.000Z",
      "2026-10-26T03:30:00.000Z",
      "2026-10-29T03:30:00.000Z",
    ]);
    const s = await saveSchedule(
      null,
      { name: "INTP10 Patch check", kind: "REQUEST", subject: "P10 generated now", requesterId, startsAt: new Date(Date.now() + 86_400_000), recurrence: "DAILY", interval: 1, timeZone: "UTC" },
      techId,
    );
    const results = await Promise.allSettled([generateNow(s.id, techId), generateNow(s.id, techId)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.request.count({ where: { subject: "P10 generated now" } })).toBe(1);
    const after = await db.maintenanceSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.nextRunAt?.getTime()).toBe(s.nextRunAt?.getTime());
    expect(after.runCount).toBe(1);
  });
});

describe("saved views", () => {
  it("are per person, replace by name, and only hold what the list understands", async () => {
    const v = await saveView(techId, "  P10 Overdue VPN  ", "?view=overdue&q=vpn&page=2&col=site&hack=1");
    expect(v).toMatchObject({ name: "P10 Overdue VPN", params: "view=overdue&q=vpn", columns: ["site"] });
    expect(viewHref(v)).toBe("/requests?view=overdue&q=vpn&col=site");
    const again = await saveView(techId, "P10 Overdue VPN", "?view=mine");
    expect(again.id).toBe(v.id);
    expect(again.params).toBe("view=mine");
    await expect(saveView(techId, "   ", "")).rejects.toThrow(/Name the view/);
    expect((await listSavedViews(requesterId)).length).toBe(0);
    expect(await deleteView(requesterId, v.id)).toBe(false);
    expect(await deleteView(techId, v.id)).toBe(true);
  });
});
