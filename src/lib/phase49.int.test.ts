// Phase 49: the reference's project notification rules, milestones and project comments.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addProjectComment, deleteProjectComment, editProjectComment, projectCommentsFor } from "@/lib/projects/comments";
import { addMilestone, closes, deleteMilestone, milestoneEvents, saveMilestone, setMilestoneOwner, toggleMilestone } from "@/lib/projects/milestones";
import { defaultMemberRoleId, saveProject, setMember } from "@/lib/projects/service";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";

const MARK = "@p49.int.test";
const P = "INTP49 ";
const EVENTS = NOTIFICATION_EVENTS.filter((e) => e.module === "project" && !["project.member.added", "project.status.members", "project.task.assigned"].includes(e.event)).map((e) => e.event);
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
/** Full rights on projects, as an administrator has. */
const allGrants: Grant[] = (["view", "create", "edit", "delete"] as const).map((action) => ({ module: "projects", action, scope: "ALL" }));
const commenter = (p: Person, grants: Grant[] = allGrants) => ({ id: p.id, name: p.name, grants, groupIds: [], siteIds: [] });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `{{project.ref}} ${event}`, body: "{{actor.name}} {{owner.name}} {{milestone.title}} {{comment.body}} {{change.ref}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` } } });
const total = (who: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { contains: " project." } } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...projects.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id)]), ...changes.map((c) => c.id)];
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { toAddresses: { hasSome: Object.values(people).map((p) => p.email) } }] } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const name of ["actor", "owner", "owner2", "ms1", "ms2", "changeowner", "member"]) people[name] = { id: "", name: `P49 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

async function newProject(title: string) {
  const p = await saveProject(null, { title: `${P}${title}`, ownerId: people.owner.id }, actorOf(people.actor));
  const role = (await defaultMemberRoleId())!;
  for (const who of ["ms1", "ms2", "member", "actor"]) await setMember(p.id, people[who].id, role, actorOf(people.owner));
  return p;
}

describe("the project rules", () => {
  it("ship switched off, as in the reference", () => {
    expect(EVENTS).toHaveLength(20);
    for (const e of NOTIFICATION_EVENTS.filter((x) => EVENTS.includes(x.event))) expect(e.defaultEnabled, e.event).toBe(false);
  });

  it("tell a new owner and the owner it was taken from", async () => {
    const p = await newProject("Owners");
    expect(await count("owner", "project.assigned")).toBe(1);
    await saveProject(p.id, { title: p.title, ownerId: people.owner2.id }, actorOf(people.actor));
    expect(await count("owner2", "project.assigned")).toBe(1);
    expect(await count("owner", "project.reassigned")).toBe(1);
    // Saving again without a new owner tells nobody.
    await saveProject(p.id, { title: `${p.title}, renamed`, ownerId: people.owner2.id }, actorOf(people.actor));
    expect(await count("owner2", "project.assigned")).toBe(1);
    // Taking a project for oneself tells only the one who had it.
    await saveProject(p.id, { title: p.title, ownerId: people.actor.id }, actorOf(people.actor));
    expect(await count("actor", "project.assigned")).toBe(0);
    expect(await count("owner2", "project.reassigned")).toBe(1);
  });

  it("tell the owner of the change that started the project when it closes or is canceled", async () => {
    const p = await newProject("From a change");
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard, ownerId: people.changeowner.id }, actorOf(people.actor), { canChooseWorkflow: true });
    await db.projectChange.create({ data: { projectId: p.id, changeId: change.id, kind: "INITIATED" } });
    await saveProject(p.id, { title: p.title, statusId: "pstatus_in_progress" }, actorOf(people.actor));
    expect(await count("changeowner", "project.closed.changeOwner")).toBe(0);
    await saveProject(p.id, { title: p.title, statusId: "pstatus_canceled" }, actorOf(people.actor));
    expect(await count("changeowner", "project.closed.changeOwner")).toBe(1);
  });
});

describe("the milestone rules", () => {
  it("tell new and previous owners, and the project owner of reschedules and projected ends", async () => {
    const p = await newProject("Milestones");
    const a = await addMilestone(p.id, `${P}Pilot`, new Date("2026-11-10T00:00:00Z"), actorOf(people.actor), people.ms1.id);
    expect(await count("ms1", "project.milestone.assigned")).toBe(1);
    await setMilestoneOwner(p.id, a.id, people.ms2.id, actorOf(people.actor));
    expect(await count("ms2", "project.milestone.assigned")).toBe(1);
    expect(await count("ms1", "project.milestone.reassigned")).toBe(1);
    const fields = { title: a.title, ownerId: people.ms2.id, dueDate: new Date("2026-11-10T00:00:00Z") };
    // Nothing that matters changed: nobody hears.
    await saveMilestone(p.id, a.id, { ...fields, description: "Pilot on two floors" }, actorOf(people.actor));
    expect(await count("owner", "project.milestone.rescheduled.projectOwner")).toBe(0);
    await saveMilestone(p.id, a.id, { ...fields, startDate: new Date("2026-11-01T00:00:00Z") }, actorOf(people.actor));
    expect(await count("owner", "project.milestone.rescheduled.projectOwner")).toBe(1);
    expect(await count("ms2", "project.milestone.rescheduled.owner")).toBe(1);
    await saveMilestone(p.id, a.id, { ...fields, startDate: new Date("2026-11-01T00:00:00Z"), projectedEnd: new Date("2026-11-14T00:00:00Z") }, actorOf(people.actor));
    expect(await count("owner", "project.milestone.projected")).toBe(1);
    expect(await total("actor")).toBe(0);
  });

  it("tell the project owner as milestones close and when the last one does", async () => {
    const p = await newProject("Closing");
    const a = await addMilestone(p.id, `${P}One`, null, actorOf(people.actor));
    const b = await addMilestone(p.id, `${P}Two`, null, actorOf(people.actor));
    await toggleMilestone(p.id, a.id, actorOf(people.actor));
    expect(await db.projectMilestone.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ statusId: "pstatus_closed", done: true });
    expect(await count("owner", "project.milestone.closed")).toBe(1);
    expect(await count("owner", "project.milestone.allClosed")).toBe(0);
    // Canceled is completed but not closed: it ends the plan without a "closed" mail.
    await saveMilestone(p.id, b.id, { title: b.title, statusId: "pstatus_canceled" }, actorOf(people.actor));
    expect(await count("owner", "project.milestone.closed")).toBe(1);
    await toggleMilestone(p.id, a.id, actorOf(people.actor));
    expect(await db.projectMilestone.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ statusId: "pstatus_open", done: false });
    await toggleMilestone(p.id, a.id, actorOf(people.actor));
    expect(await count("owner", "project.milestone.closed")).toBe(2);
    expect(await count("owner", "project.milestone.allClosed")).toBe(1);
    // Deleting moves the milestone to the trash with its tasks (Phase 190).
    const t = await db.projectTask.create({ data: { projectId: p.id, milestoneId: b.id, title: `${P}Task` } });
    await deleteMilestone(p.id, b.id, actorOf(people.actor));
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ milestoneId: b.id, trashedAt: expect.any(Date) });
  });

  it("work out what changed (pure)", () => {
    const base = { ownerId: "a", startDate: null, dueDate: new Date("2026-11-01"), projectedEnd: null, closed: false };
    expect(milestoneEvents(null, { ...base, closed: true })).toMatchObject({ assignedTo: "a", previousOwner: null, rescheduled: false, closed: false });
    expect(milestoneEvents(base, { ...base, ownerId: null })).toMatchObject({ assignedTo: null, previousOwner: null });
    expect(milestoneEvents(base, { ...base, dueDate: new Date("2026-11-02") }).rescheduled).toBe(true);
    expect(milestoneEvents(base, { ...base, dueDate: new Date("2026-11-01") }).rescheduled).toBe(false);
    expect(closes({ statusType: "COMPLETED", systemKey: "canceled" })).toBe(false);
    expect(closes({ statusType: "COMPLETED", systemKey: null })).toBe(true);
  });
});

describe("project and milestone comments", () => {
  it("tell the project owner of comments on the project, and the milestone owner of theirs", async () => {
    const p = await newProject("Comments");
    const m = await addMilestone(p.id, `${P}Cutover`, null, actorOf(people.actor), people.ms1.id);
    const member = commenter(people.member);
    const c = await addProjectComment(member, p.id, null, { body: "Kick-off is Monday" });
    await addProjectComment(member, p.id, null, { body: "Moved to Tuesday" }, c.id);
    const reply = (await projectCommentsFor(p.id, null))[0].replies[0];
    await editProjectComment(member, c.id, { body: "Kick-off is Monday 9:00" });
    await editProjectComment(member, reply.id, { body: "Moved to Tuesday 10:00" });
    for (const event of ["added", "replied", "edited", "reply.updated"]) expect(await count("owner", `project.comment.${event}`), event).toBe(1);
    const mc = await addProjectComment(member, p.id, m.id, { body: "Window booked" });
    expect(await count("ms1", "project.milestone.comment.added")).toBe(1);
    // Milestone comments stay off the project's own tab.
    expect((await projectCommentsFor(p.id, null)).map((x) => x.id)).toEqual([c.id]);
    // A reply must be in the same thread.
    await expect(addProjectComment(member, p.id, null, { body: "Wrong thread" }, mc.id)).rejects.toThrow("no longer exists");
    // Only the author or someone managing the members changes a comment.
    const ownGrants: Grant[] = [
      { module: "projects", action: "view", scope: "OWN" },
      { module: "projects", action: "edit", scope: "OWN" },
    ];
    await expect(editProjectComment(commenter(people.ms2, ownGrants), mc.id, { body: "Mine now" })).rejects.toThrow("only change your own");
    await deleteProjectComment(commenter(people.owner), mc.id);
    expect(await count("ms1", "project.milestone.comment.deleted")).toBe(1);
    // Nobody hears of their own comment.
    await addProjectComment(commenter(people.owner), p.id, null, { body: "Noted" });
    expect(await count("owner", "project.comment.added")).toBe(1);
  });

  it("keep people who see only their own milestones out of other milestones' comments", async () => {
    const p = await newProject("Limited");
    const role = await db.projectRole.findFirstOrThrow({ where: { visibility: "MILESTONES" } });
    await setMember(p.id, people.member.id, role.id, actorOf(people.owner));
    const other = await addMilestone(p.id, `${P}Not theirs`, null, actorOf(people.actor), people.ms1.id);
    const view: Grant[] = [{ module: "projects", action: "view", scope: "OWN" }];
    await expect(addProjectComment(commenter(people.member, view), p.id, other.id, { body: "Hello" })).rejects.toThrow("not available");
  });
});
