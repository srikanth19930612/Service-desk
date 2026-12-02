// Phase 330: the milestone form draws each date as a day and sends back that day's midnight. An
// actual end stamped with a time of day (by closing) or an actual start from the tasks was put back
// as midnight by any later save of the form, even one that only renamed the milestone, and the
// history recorded "Actual end" as changed. A day sent equal to the stored one now keeps the time.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { keepStoredMoments, saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { saveProject, type Actor } from "@/lib/projects/service";

const MARK = "@p330.int.test";
const P = "INTP330 ";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const REFUSED = "This milestone was changed after you opened this page. Saving would replace those changes with the values here.";
let lead: Actor;
let other: Actor;

async function cleanup() {
  const pids = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const mids = (await db.projectMilestone.findMany({ where: { projectId: { in: pids } }, select: { id: true } })).map((m) => m.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...pids, ...mids, ...uids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...pids, ...mids] } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string, name: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" };
  };
  lead = await make("lead", "P330 Lead");
  other = await make("other", "P330 Other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));
const milestone = (id: string) => db.projectMilestone.findUniqueOrThrow({ where: { id } });
const updates = (id: string) => db.auditLog.findMany({ where: { entityType: "ProjectMilestone", entityId: id, action: "milestone.updated" }, orderBy: { createdAt: "asc" } });
const fieldsOf = (e: { changes: unknown }) => ((e.changes as { changes: { field: string }[] }).changes ?? []).map((c) => c.field);

/** As the form draws a date (its UTC day) and posts it back (that day's midnight). */
const asPosted = (d: Date | null) => (d ? day(d.toISOString().slice(0, 10)) : null);
/** What the milestone's edit page posts, untouched: every field it shows, dates as days. */
async function form(mid: string) {
  const m = await milestone(mid);
  return {
    title: m.title,
    description: m.description,
    ownerId: m.ownerId,
    statusId: m.statusId,
    priorityId: m.priorityId,
    startDate: asPosted(m.startDate),
    dueDate: asPosted(m.dueDate),
    actualStart: asPosted(m.actualStart),
    actualEnd: asPosted(m.actualEnd),
    estimatedHours: m.estimatedHours,
    actualHours: m.actualHours,
    projectedEnd: asPosted(m.projectedEnd),
  };
}

async function planned(name: string) {
  const p = await saveProject(null, { title: `${P}${name}` }, lead);
  const m = await saveMilestone(p.id, null, { title: `${name} build`, startDate: day("2026-11-11"), dueDate: day("2026-11-14") }, lead);
  return { pid: p.id, mid: m.id };
}

describe("keepStoredMoments (pure)", () => {
  const stamped = new Date("2026-11-20T14:33:00Z");
  it("keeps the stored moment for the same day sent as midnight", () => {
    expect(keepStoredMoments({ actualEnd: stamped }, { actualEnd: day("2026-11-20") })).toEqual({ actualEnd: stamped });
  });
  it("takes another day, a cleared date and a precise moment as sent", () => {
    expect(keepStoredMoments({ actualEnd: stamped }, { actualEnd: day("2026-11-21") })).toEqual({ actualEnd: day("2026-11-21") });
    expect(keepStoredMoments({ actualEnd: stamped }, { actualEnd: null })).toEqual({ actualEnd: null });
    const later = new Date("2026-11-20T16:00:00Z");
    expect(keepStoredMoments({ actualEnd: stamped }, { actualEnd: later })).toEqual({ actualEnd: later });
  });
  it("leaves a date the save does not send alone", () => {
    expect(keepStoredMoments({ actualEnd: stamped }, {})).toEqual({});
  });
});

describe("a form save that leaves the dates alone", () => {
  it("keeps the actual end closing stamped and records only what changed", async () => {
    const { pid, mid } = await planned("stamped");
    const stamped = new Date("2026-11-20T14:33:00Z");
    await db.projectMilestone.update({ where: { id: mid }, data: { actualEnd: stamped, actualStart: new Date("2026-11-12T09:15:00Z") } });

    await saveMilestone(pid, mid, { ...(await form(mid)), title: "stamped build, renamed" }, lead);
    const m = await milestone(mid);
    expect(m.actualEnd).toEqual(stamped);
    expect(m.actualStart).toEqual(new Date("2026-11-12T09:15:00Z"));
    const last = (await updates(mid)).at(-1)!;
    expect(fieldsOf(last)).toEqual(["title"]);

    // Saving it again untouched changes nothing and records nothing.
    const before = (await updates(mid)).length;
    await saveMilestone(pid, mid, await form(mid), lead);
    expect((await updates(mid)).length).toBe(before);
  });

  it("keeps the time a real close stamped", async () => {
    const { pid, mid } = await planned("closed");
    await toggleMilestone(pid, mid, lead);
    const closed = await milestone(mid);
    expect(closed.done).toBe(true);
    expect(closed.actualEnd).not.toBeNull();
    await saveMilestone(pid, mid, { ...(await form(mid)), description: "Signed off." }, lead);
    expect((await milestone(mid)).actualEnd).toEqual(closed.actualEnd);
    expect(fieldsOf((await updates(mid)).at(-1)!)).toEqual(["description"]);
  });

  it("still takes another day, and a cleared actual end, as typed", async () => {
    const { pid, mid } = await planned("typed");
    await db.projectMilestone.update({ where: { id: mid }, data: { actualEnd: new Date("2026-11-20T14:33:00Z") } });
    await saveMilestone(pid, mid, { ...(await form(mid)), actualEnd: day("2026-11-21") }, lead);
    expect((await milestone(mid)).actualEnd).toEqual(day("2026-11-21"));
    expect(fieldsOf((await updates(mid)).at(-1)!)).toEqual(["actualEnd"]);
    await saveMilestone(pid, mid, { ...(await form(mid)), actualEnd: null }, lead);
    expect((await milestone(mid)).actualEnd).toBeNull();
  });
});

describe("the edit page's mark (Phase 276)", () => {
  it("a page opened after the close saves without asking", async () => {
    const { pid, mid } = await planned("after");
    await toggleMilestone(pid, mid, other);
    await tick();
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await form(mid);
    await saveMilestone(pid, mid, { ...drawn, title: "after build, renamed" }, lead, { unseenSince: seen, zone: "UTC" });
    expect((await milestone(mid)).title).toBe("after build, renamed");
  });

  it("a page opened before the close still asks before clearing its actual end", async () => {
    const { pid, mid } = await planned("before");
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await form(mid);
    await tick();
    await toggleMilestone(pid, mid, other);
    await expect(saveMilestone(pid, mid, { ...drawn, title: "before build, renamed" }, lead, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: expect.arrayContaining([expect.stringMatching(/^Actual end: changed to .+ by P330 Other, /)]) },
    });
  });
});
