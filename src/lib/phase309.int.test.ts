// Phase 309: "Still with this person" also lists the CAB votes and change or release stage sign-offs
// still waiting on them, each linked to its record, as their own approvals page counts them: a vote in
// the current, undecided round of a change at its CAB stage; a sign-off of a stage they may approve.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p309.int.test";
const P = "INTP309 ";
type Who = { id: string; name: string; type: "user" };
let tech: Who;
let other: Who;
let workflowId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** A change at `stage` with one CAB round whose votes are given. */
async function voting(title: string, stage: string, votes: [string, "PENDING" | "APPROVED"][], round: { isCurrent?: boolean } = {}) {
  const { change } = await createChange({ title: `${P}${title}`, workflowId }, other, { canChooseWorkflow: true });
  await db.change.update({ where: { id: change.id }, data: { stage, cabStatus: "PENDING" } });
  await db.cabRound.create({
    data: { changeId: change.id, round: 1, cabName: "INTP309 CAB", rule: "ALL", isCurrent: round.isCurrent ?? true, votes: { create: votes.map(([approverId, decision]) => ({ approverId, decision })) } },
  });
  return change;
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P309 Tech", userType: "TECHNICIAN" } });
  const o = await db.user.create({ data: { email: `other${MARK}`, name: "P309 Other", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  other = { id: o.id, name: o.name, type: "user" };
  workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Still with this person: CAB votes and stage sign-offs", () => {
  it("lists the votes and sign-offs waiting on them, each linked, and leaves out the rest", async () => {
    const prefix = (await getSetting("itsm")).changePrefix;
    const waiting = await voting("Core switch", "cab", [[tech.id, "PENDING"], [other.id, "PENDING"]]);
    await voting("Already voted", "cab", [[tech.id, "APPROVED"]]);
    await voting("Old round", "cab", [[tech.id, "PENDING"]], { isCurrent: false });
    await voting("Past the CAB", "implementation", [[tech.id, "PENDING"]]);
    // A change in submission that waits for their sign-off as its change approver.
    const { change: signOff } = await createChange({ title: `${P}New VPN`, workflowId, approverId: tech.id }, other, { canChooseWorkflow: true });

    const work = await workWithPerson(tech.id, { technician: true });
    expect(work.open).toContainEqual({
      key: "cabVotes",
      label: "CAB votes waiting on them",
      count: 1,
      items: [{ name: `${prefix}${waiting.number} ${P}Core switch`, href: `/changes/${waiting.number}` }],
    });
    expect(work.open).toContainEqual({
      key: "signOffs",
      label: "Stage sign-offs waiting on them",
      count: 1,
      items: [{ name: `${prefix}${signOff.number} ${P}New VPN (Submission)`, href: `/changes/${signOff.number}` }],
    });
    // The other voter's line counts only their own pending vote.
    expect((await workWithPerson(other.id, { technician: true })).open.find((w) => w.key === "cabVotes")?.count).toBe(1);
  });
});
