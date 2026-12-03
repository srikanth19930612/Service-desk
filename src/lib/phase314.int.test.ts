// Phase 314: "Still with this person" lists the open request tasks they own and the approvals waiting
// on them, each linked, as Phase 308 did for purchase orders: no list narrows to one person, so the
// counts alone left an admin to find them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { formatRef } from "@/lib/requests/ref";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import { LISTED_AT_MOST, workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p314.int.test";
const P = "INTP314 ";
let actor: Actor & { id: string; name: string; type: "user" };
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const records = [...reqs, ...problems, ...changes, ...releases].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: records } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P314 Requester" } })).id;
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P314 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const request = (subject: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, actor, { source: "console" });

describe("work still with a person, listed", () => {
  it("links each open task they own and each approval waiting on them", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P314 Tech", userType: "TECHNICIAN" } });
    const other = await db.user.create({ data: { email: `other${MARK}`, name: "P314 Other", userType: "TECHNICIAN" } });
    const [prefixes, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);

    // Tasks: two open on one request, one completed, one on a request in the trash.
    const printer = await request("Printer");
    const gone = await request("Gone");
    await db.request.update({ where: { id: gone.id }, data: { isDeleted: true } });
    const toner = await db.requestTask.create({ data: { requestId: printer.id, title: `${P}Check toner`, ownerId: tech.id } });
    const drum = await db.requestTask.create({ data: { requestId: printer.id, title: `${P}Swap drum`, ownerId: tech.id } });
    await db.requestTask.create({ data: { requestId: printer.id, title: `${P}Done`, ownerId: tech.id, status: "COMPLETED" } });
    await db.requestTask.create({ data: { requestId: gone.id, title: `${P}Trashed`, ownerId: tech.id } });

    // Approvals: a request's (theirs), one delegated to them, one they delegated away, one decided, one in a stage not yet active.
    const laptop = await request("Laptop");
    const handed = await request("Handed");
    const away = await request("Away");
    const decided = await request("Decided");
    const later = await request("Later");
    const stage = (requestId: string, approval: object, isActive = true) => db.approvalStage.create({ data: { requestId, stage: 1, isActive, approvals: { create: approval as never } } });
    await stage(laptop.id, { approverId: tech.id });
    await stage(handed.id, { approverId: other.id, delegatedToId: tech.id });
    await stage(away.id, { approverId: tech.id, delegatedToId: other.id });
    await stage(decided.id, { approverId: tech.id, status: "APPROVED" });
    await stage(later.id, { approverId: tech.id }, false);
    // A problem's, a change's and a release's level waiting on them.
    const problem = await createProblem({ title: `${P}Outage` }, actor);
    await db.problemApprovalLevel.create({ data: { problemId: problem.id, position: 1, name: "L1", isActive: true, approvals: { create: { approverId: tech.id } } } });
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const change = (await createChange({ title: `${P}Patch`, workflowId }, actor, { canChooseWorkflow: true })).change;
    await db.changeApprovalLevel.create({ data: { changeId: change.id, stage: "submission", position: 1, name: "L1", isActive: true, approvals: { create: { approverId: tech.id } } } });
    const release = await createRelease({ title: `${P}Roll-out` }, actor);
    await db.releaseApprovalLevel.create({ data: { releaseId: release.id, stage: "submission", position: 1, name: "L1", isActive: true, approvals: { create: { approverId: tech.id } } } });

    const work = await workWithPerson(tech.id, { technician: true });
    const line = (key: string) => work.open.find((w) => w.key === key);
    expect(line("tasks")).toMatchObject({
      count: 2,
      items: [
        { name: `${P}Check toner (${formatRef(printer, prefixes)})`, href: `/tasks/request/${toner.id}` },
        { name: `${P}Swap drum (${formatRef(printer, prefixes)})`, href: `/tasks/request/${drum.id}` },
      ],
    });
    expect(line("approvals")).toMatchObject({
      count: 5,
      items: [
        { name: `${formatRef(laptop, prefixes)} ${P}Laptop`, href: `/requests/${laptop.number}?tab=approvals` },
        { name: `${formatRef(handed, prefixes)} ${P}Handed`, href: `/requests/${handed.number}?tab=approvals` },
        { name: `${itsm.problemPrefix}${problem.number} ${P}Outage`, href: `/problems/${problem.number}?tab=approvals` },
        { name: `${itsm.changePrefix}${change.number} ${P}Patch`, href: `/changes/${change.number}?tab=stages` },
        { name: `${itsm.releasePrefix}${release.number} ${P}Roll-out`, href: `/releases/${release.number}?tab=stages` },
      ],
    });
  });

  it(`lists at most ${LISTED_AT_MOST} and counts them all`, async () => {
    const busy = await db.user.create({ data: { email: `busy${MARK}`, name: "P314 Busy", userType: "TECHNICIAN" } });
    const r = await request("Busy");
    await db.requestTask.createMany({ data: Array.from({ length: LISTED_AT_MOST + 1 }, (_, i) => ({ requestId: r.id, title: `${P}Task ${String(i).padStart(2, "0")}`, ownerId: busy.id, createdAt: new Date(Date.UTC(2031, 0, 1, 0, i)) })) });
    const tasks = (await workWithPerson(busy.id, { technician: true })).open.find((w) => w.key === "tasks");
    expect(tasks?.count).toBe(LISTED_AT_MOST + 1);
    expect(tasks?.items).toHaveLength(LISTED_AT_MOST);
    expect(tasks?.items?.[0].name).toContain(`${P}Task 00`);
  });

  it("lists a requester's approvals too", async () => {
    const manager = await db.user.create({ data: { email: `manager${MARK}`, name: "P314 Manager" } });
    const r = await request("Desk");
    await db.approvalStage.create({ data: { requestId: r.id, stage: 1, isActive: true, approvals: { create: { approverId: manager.id } } } });
    const prefixes = await getSetting("requests");
    expect((await workWithPerson(manager.id, { technician: false })).open).toEqual([
      { key: "approvals", label: "Approvals waiting on them", count: 1, items: [{ name: `${formatRef(r, prefixes)} ${P}Desk`, href: `/requests/${r.number}?tab=approvals` }] },
    ]);
  });
});
