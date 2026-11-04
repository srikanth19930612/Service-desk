// Phase 146: projects come in through the import wizard (the reference's sample columns read as
// they are), and the project list's feed shows what happened in the projects a person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { applyWizard, validateWizard } from "@/lib/imports/wizard";
import type { Grant } from "@/lib/permissions";
import { projectFeeds } from "@/lib/projects/feeds";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, setMember } from "@/lib/projects/service";

const MARK = "@p146.int.test";
const P = "INTP146 ";
type Person = { id: string; name: string };
const people: Record<string, Person> = {};
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const view: Grant[] = [{ module: "projects", action: "view", scope: "OWN" }];
const scoped = (p: Person) => ({ id: p.id, name: p.name, grants: view, groupIds: [], siteIds: [] });
const HEAD =
  "Project ID,Title,Description,Project Code,Project Requester,Owner,Priority,Status,Project Type,Scheduled Start Time,Scheduled End Time,Actual Start Time,Actual End Time,Estimated Hours,Actual Hours,Estimated Cost,Actual Cost,Projected End Time,Percentage Completion,Site,Department,Created By,Created Time,Deleted Time,Project Template";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const ids = projects.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id)]);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.importRun.deleteMany({ where: { fileName: { startsWith: "intp146" } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const [k, type] of [["admin", "TECHNICIAN"], ["lead", "TECHNICIAN"], ["leader", "TECHNICIAN"], ["asker", "REQUESTER"]] as const) {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name: `P146 ${k}`, userType: type } });
    people[k] = { id: u.id, name: u.name };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("importing projects", () => {
  it("adds projects from the reference's columns, matching people and lists by name", async () => {
    const csv = `${HEAD}\n,${P}Office move,Move the team,MOVE-1,asker${MARK},P146 lead,high,Onhold,Rollout,2027-01-04,2027-02-26,2027-01-05 09:30:00,-,120,99,5000,10,2027-03-01,40,N/A,N/A,Someone,2026-01-01 00:00:00,-,`;
    const { rows, error } = await validateWizard("projects", csv, { actorId: people.admin.id, fileName: "intp146-a.csv" });
    expect(error).toBeUndefined();
    expect(rows[0].errors).toEqual([]);
    expect(await applyWizard("projects", "intp146-a.csv", rows, people.admin.id)).toEqual({ created: 1, updated: 0 });
    const p = await db.project.findFirstOrThrow({
      where: { title: `${P}Office move` },
      include: { status: true, priority: true, type: true, members: { include: { role: true } } },
    });
    expect([p.code, p.status.name, p.priority?.name, p.type?.name, p.requesterId, p.ownerId]).toEqual(["MOVE-1", "On hold", "High", "Rollout", people.asker.id, people.lead.id]);
    expect([p.startDate?.toISOString(), p.endDate?.toISOString(), p.projectedEnd?.toISOString()]).toEqual(["2027-01-04T00:00:00.000Z", "2027-02-26T00:00:00.000Z", "2027-03-01T00:00:00.000Z"]);
    expect(p.actualStart).not.toBeNull();
    expect([p.estimatedHours, Number(p.estimatedCost), p.percentComplete, p.createdById]).toEqual([120, 5000, 40, people.admin.id]);
    expect(p.members.map((m) => [m.userId, m.role.systemKey])).toEqual([[people.lead.id, "manager"]]);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: p.id, action: "project.created" } });
    expect(log.changes).toEqual({ detail: "Imported from intp146-a.csv." });
  });

  it("updates a project by its Project ID, changing only the filled cells", async () => {
    const p = await db.project.findFirstOrThrow({ where: { title: `${P}Office move` } });
    const csv = `Project ID,Title,Priority,Percentage Completion,Description\nPJ-${p.number},,Low,75,`;
    const { rows } = await validateWizard("projects", csv, { actorId: people.admin.id, fileName: "intp146-b.csv" });
    expect(rows[0].existing).toBe(true);
    expect(await applyWizard("projects", "intp146-b.csv", rows, people.admin.id)).toEqual({ created: 0, updated: 1 });
    const after = await db.project.findUniqueOrThrow({ where: { id: p.id }, include: { priority: true } });
    expect([after.title, after.priority?.name, after.percentComplete, after.description, after.code]).toEqual([`${P}Office move`, "Low", 75, "Move the team", "MOVE-1"]);
  });

  it("says what is wrong with each row and writes nothing", async () => {
    const csv = `Title,Owner,Priority,Scheduled Start Time,Scheduled End Time,Percentage Completion\n${P}Bad,asker${MARK},Urgentish,2027-02-01,2027-01-01,140\n,,,,,`;
    const { rows } = await validateWizard("projects", csv, { actorId: people.admin.id, fileName: "intp146-c.csv" });
    expect(rows[0].errors).toEqual([
      'No priority called "Urgentish".',
      `The owner "asker${MARK}" is not a technician.`,
      "The scheduled end is before the start.",
      "The percentage completion must be a whole number from 0 to 100.",
    ]);
    expect(rows[1].errors).toEqual(["A title is needed."]);
    await expect(applyWizard("projects", "intp146-c.csv", rows, people.admin.id)).rejects.toThrow(/Fix the rows/);
    expect(await db.project.count({ where: { title: `${P}Bad` } })).toBe(0);
  });
});

describe("project feeds", () => {
  it("show what happened in the person's projects, without the milestones their role hides", async () => {
    const p = await saveProject(null, { title: `${P}Feed`, ownerId: people.lead.id }, actorOf(people.lead));
    await setMember(p.id, people.leader.id, "prole_leader", actorOf(people.lead));
    await addMilestone(p.id, `${P}Not the leader's`, null, actorOf(people.lead), people.lead.id);
    await db.auditLog.create({ data: { actorId: people.lead.id, actorType: "user", action: "worklog.added", entityType: "Project", entityId: p.id, changes: { minutes: 90 } } });

    const lead = await projectFeeds(scoped(people.lead), { q: `${P}Feed` });
    expect(lead.map((f) => f.title)).toEqual(expect.arrayContaining(["Project created", "Milestone added", "Milestone created"]));
    expect(lead.every((f) => f.project.id === p.id)).toBe(true);
    expect(lead.find((f) => f.title === "Time logged")?.detail).toBe("1h 30m");
    expect(lead[lead.length - 1].by).toBe("P146 lead");

    const leader = await projectFeeds(scoped(people.leader), { q: `${P}Feed` });
    expect(leader.map((f) => f.title)).toContain("Project created");
    expect(leader.some((f) => /Milestone/.test(f.title))).toBe(false);

    // Someone outside the project sees none of it; a search for another project finds nothing here.
    expect(await projectFeeds(scoped(people.asker), { q: `${P}Feed` })).toEqual([]);
    expect(await projectFeeds(scoped(people.lead), { q: `${P}Nothing like it` })).toEqual([]);
  });
});
