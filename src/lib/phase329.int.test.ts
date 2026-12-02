// Phase 329: changes the project's rules make to its milestones (auto-schedule moving their dates
// with the project's start, auto-close closing them with the project) and the owner Change to
// requester takes off them (Phase 326) were written without a word in the milestone's history. A
// milestone edit page opened before them put the old values back without asking (Phase 276 compares
// against that history). Each such change is now in the milestone's history, by the person whose
// save made it and with the reason, so the page asks first.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { CLOSED_WITH_PROJECT, MOVED_WITH_PROJECT } from "@/lib/projects/rules";
import { saveProject, saveProjectRule, setProjectClosed, type Actor } from "@/lib/projects/service";
import { changeToRequester } from "@/lib/users/to-requester";

const MARK = "@p329.int.test";
const P = "INTP329 ";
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
  lead = await make("lead", "P329 Lead");
  other = await make("other", "P329 Other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));
const milestone = (id: string) => db.projectMilestone.findUniqueOrThrow({ where: { id }, include: { status: true } });
const entries = (id: string) =>
  db.auditLog.findMany({ where: { entityType: "ProjectMilestone", entityId: id, action: "milestone.updated" }, orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } });

/** A project from 10 to 20 November with the given rules, and a milestone from 11 to 14 November. */
async function planned(name: string, rules: ("autoSchedule" | "autoClose")[]) {
  const p = await saveProject(null, { title: `${P}${name}`, startDate: day("2026-11-10"), endDate: day("2026-11-20") }, lead);
  for (const r of rules) await saveProjectRule(p.id, r, true, lead);
  const m = await saveMilestone(p.id, null, { title: `${name} build`, startDate: day("2026-11-11"), dueDate: day("2026-11-14") }, lead);
  return { pid: p.id, mid: m.id };
}

/** What the milestone's edit page sends: every field it shows, as drawn. */
async function page(mid: string) {
  const m = await milestone(mid);
  return { title: m.title, description: m.description, ownerId: m.ownerId, statusId: m.statusId, startDate: m.startDate, dueDate: m.dueDate };
}

describe("auto-schedule: milestones moved with the project's start", () => {
  it("records the move in each milestone's history, and a page opened before asks before moving it back", async () => {
    const { pid, mid } = await planned("moved", ["autoSchedule"]);
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await page(mid);
    await tick();
    await saveProject(pid, { title: `${P}moved`, startDate: day("2026-11-12"), endDate: day("2026-11-22") }, other);

    const m = await milestone(mid);
    expect([m.startDate, m.dueDate]).toEqual([day("2026-11-13"), day("2026-11-16")]);
    const [entry] = await entries(mid);
    expect(entry.actor?.name).toBe("P329 Other");
    expect(entry.changes).toMatchObject({ detail: MOVED_WITH_PROJECT, changes: [{ field: "startDate" }, { field: "dueDate" }] });

    await expect(saveMilestone(pid, mid, { ...drawn, title: `${drawn.title}, renamed` }, lead, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(/^Schedule start: changed to .+ by P329 Other, /), expect.stringMatching(/^Schedule end: changed to .+ by P329 Other, /)] },
    });
    expect((await milestone(mid)).title).toBe(drawn.title);

    // A page opened after the move saves; saving anyway moves it back.
    await saveMilestone(pid, mid, { ...(await page(mid)), title: `${drawn.title}, renamed` }, lead, { unseenSince: await seenMark("ProjectMilestone", mid), zone: "UTC" });
    await saveMilestone(pid, mid, { ...drawn, title: `${drawn.title}, renamed` }, lead);
    expect((await milestone(mid)).startDate).toEqual(day("2026-11-11"));
  });

  it("records nothing when the project's start moves without auto-schedule (the milestone stays)", async () => {
    const { pid, mid } = await planned("still", []);
    await saveProject(pid, { title: `${P}still`, startDate: day("2026-11-12") }, other);
    expect((await milestone(mid)).startDate).toEqual(day("2026-11-11"));
    expect(await entries(mid)).toEqual([]);
  });
});

describe("auto-close: milestones closed with the project", () => {
  it("records the closing in each open milestone's history, and a page opened before asks before reopening it", async () => {
    const { pid, mid } = await planned("closed", ["autoClose"]);
    const done = await saveMilestone(pid, null, { title: "closed already" }, lead);
    await toggleMilestone(pid, done.id, lead);
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await page(mid);
    await tick();
    await setProjectClosed(pid, true, other);

    const m = await milestone(mid);
    expect(m.done).toBe(true);
    const [entry] = await entries(mid);
    expect(entry.actor?.name).toBe("P329 Other");
    expect(entry.changes).toMatchObject({ detail: CLOSED_WITH_PROJECT, changes: [{ field: "statusId", to: m.status.name }, { field: "actualEnd" }] });
    // The milestone closed before is not recorded again.
    expect((await entries(done.id)).filter((e) => (e.changes as { detail?: string }).detail === CLOSED_WITH_PROJECT)).toEqual([]);

    await expect(saveMilestone(pid, mid, { ...drawn, title: `${drawn.title}, renamed` }, lead, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(new RegExp(`^Status: changed to ${m.status.name} by P329 Other, `))] },
    });
    expect((await milestone(mid)).done).toBe(true);
  });
});

describe("Change to requester: a milestone's owner taken off", () => {
  it("records it in the milestone's history, and a page opened before asks before giving it back", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P329 Tech", userType: "TECHNICIAN" } });
    // A project they manage: they stay an active member, so the old page could give it back.
    const p = await saveProject(null, { title: `${P}managed`, ownerId: tech.id }, lead);
    const mid = (await saveMilestone(p.id, null, { title: "Racks", ownerId: tech.id }, lead)).id;
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await page(mid);
    await tick();
    await changeToRequester(tech.id, lead);

    expect((await milestone(mid)).ownerId).toBeNull();
    const [entry] = (await entries(mid)).filter((e) => (e.changes as { detail?: string }).detail === "Technician changed to requester");
    expect(entry.changes).toMatchObject({ changes: [{ field: "ownerId", from: "P329 Tech", to: null }] });

    await expect(saveMilestone(p.id, mid, { ...drawn, title: "Racks, renamed" }, lead, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(/^Owner: changed to none by P329 Lead, /)] },
    });
    expect((await milestone(mid)).ownerId).toBeNull();
  });
});
