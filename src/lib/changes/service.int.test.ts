import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { addTask, setTaskStatus } from "@/lib/work/items";
import { advanceStage, cancelChange, castVote, ChangeError, createChange, sendBack, setStatus, updateChange, type ChangeActor } from "./service";

const MARK = "@ch.int.test";
let owner: ChangeActor;
let voterA: ChangeActor;
let voterB: ChangeActor;
let cabId: string;
let normal: string;
let standard: string;
let emergencyType: string;
let savedItsm: Awaited<ReturnType<typeof getSetting<"itsm">>>;

async function cleanup() {
  const changes = await db.change.findMany({ where: { title: { startsWith: "INTCH " } }, select: { id: true } });
  const ids = changes.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: ids } } });
  await db.change.deleteMany({ where: { id: { in: ids } } });
  await db.changeWindow.deleteMany({ where: { name: { startsWith: "INTCH " } } });
  await db.cab.deleteMany({ where: { name: { startsWith: "INTCH " } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const APPROVER = { canChooseWorkflow: true };

const vote = async (changeId: string, voter: ChangeActor) =>
  db.cabVote.findFirstOrThrow({ where: { approverId: voter.id!, round: { changeId, isCurrent: true } } });

beforeAll(async () => {
  await cleanup();
  savedItsm = await getSetting("itsm");
  const mk = async (n: string) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `CH ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  owner = await mk("owner");
  voterA = await mk("a");
  voterB = await mk("b");
  cabId = (await db.cab.create({ data: { name: "INTCH board", members: { create: [{ userId: voterA.id! }, { userId: voterB.id! }] } } })).id;
  normal = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  emergencyType = (await db.changeType.findUniqueOrThrow({ where: { name: "Emergency" } })).id;
});

afterAll(async () => {
  await saveSetting("itsm", savedItsm);
  await cleanup();
  await db.$disconnect();
});

const stageOf = async (id: string) => {
  const c = await db.change.findUniqueOrThrow({ where: { id }, include: { status: true } });
  return { stage: c.stage, key: c.status.systemKey, cab: c.cabStatus, completedAt: c.completedAt };
};

describe("change engine", () => {
  it("runs a standard change straight through and closes it", async () => {
    const { change } = await createChange({ title: "INTCH Rotate certificates", workflowId: standard, ownerId: owner.id }, owner, APPROVER);
    expect(await stageOf(change.id)).toMatchObject({ stage: "submission", key: "submission.default" });
    await advanceStage(change.id, null, owner);
    expect((await stageOf(change.id)).stage).toBe("implementation");

    const t = await addTask({ kind: "change", id: change.id }, { title: "Swap certs", stage: "implementation" }, owner);
    await expect(advanceStage(change.id, null, owner)).rejects.toThrow(/tasks first/);
    await setTaskStatus({ kind: "change", id: change.id }, t.id, "COMPLETED", owner);
    await advanceStage(change.id, null, owner);
    const completed = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "close.completed" } } });
    await setStatus(change.id, completed.id, "All good", owner);
    expect((await stageOf(change.id)).completedAt).not.toBeNull();
    await expect(updateChange(change.id, { title: "INTCH renamed" }, owner)).rejects.toThrow(/closed/);
  });

  it("gates on the CAB, needs every vote under the ALL rule, and restarts after a send-back", async () => {
    await saveSetting("itsm", { ...savedItsm, cabRule: "ALL" });
    const { change } = await createChange({ title: "INTCH Core switch upgrade", workflowId: normal }, owner, APPROVER);
    await advanceStage(change.id, null, owner); // planning
    await expect(advanceStage(change.id, null, owner)).rejects.toThrow(/CAB with at least one/);
    await updateChange(change.id, { cabId }, owner);
    await advanceStage(change.id, null, owner); // cab
    expect(await stageOf(change.id)).toMatchObject({ stage: "cab", key: "cab.pending", cab: "PENDING" });
    await expect(advanceStage(change.id, null, owner)).rejects.toThrow(/not approved/);
    // A non-member cannot vote; a reject needs a reason.
    await expect(castVote((await vote(change.id, voterA)).id, "APPROVED", null, voterB)).rejects.toThrow(/not yours/);
    await expect(castVote((await vote(change.id, voterB)).id, "REJECTED", "", voterB)).rejects.toBeInstanceOf(ChangeError);

    expect((await castVote((await vote(change.id, voterA)).id, "APPROVED", null, voterA)).settled).toBe(false);
    await castVote((await vote(change.id, voterB)).id, "REJECTED", "Backout plan is thin.", voterB);
    expect(await stageOf(change.id)).toMatchObject({ key: "cab.rejected", cab: "REJECTED" });

    await sendBack(change.id, "planning", "Rewrite the backout plan.", owner);
    expect(await stageOf(change.id)).toMatchObject({ stage: "planning", cab: "NOT_REQUESTED" });
    await advanceStage(change.id, null, owner);
    const rounds = await db.cabRound.findMany({ where: { changeId: change.id }, orderBy: { round: "asc" } });
    expect(rounds.map((r) => [r.round, r.isCurrent])).toEqual([[1, false], [2, true]]);
    await castVote((await vote(change.id, voterA)).id, "APPROVED", null, voterA);
    await castVote((await vote(change.id, voterB)).id, "APPROVED", null, voterB);
    expect(await stageOf(change.id)).toMatchObject({ key: "cab.approved", cab: "APPROVED" });
    await advanceStage(change.id, null, owner);
    expect((await stageOf(change.id)).stage).toBe("implementation");
    const mails = await db.emailMessage.count({ where: { entityType: "Change", entityId: change.id, toAddresses: { has: `a${MARK}` } } });
    expect(mails).toBeGreaterThan(0);
  });

  it("settles on the first decision under the ANY rule and refuses late votes", async () => {
    await saveSetting("itsm", { ...savedItsm, cabRule: "ANY" });
    const { change } = await createChange({ title: "INTCH Firewall rule", workflowId: normal, cabId }, owner, APPROVER);
    await advanceStage(change.id, null, owner);
    await advanceStage(change.id, null, owner);
    await castVote((await vote(change.id, voterB)).id, "APPROVED", null, voterB);
    expect((await stageOf(change.id)).cab).toBe("APPROVED");
    await expect(castVote((await vote(change.id, voterA)).id, "REJECTED", "Too late", voterA)).rejects.toThrow(/already closed/);
  });

  it("blocks schedules inside a freeze window unless the change is an emergency", async () => {
    await saveSetting("itsm", { ...savedItsm, freezeBehaviour: "BLOCK" });
    await db.changeWindow.create({
      data: { name: "INTCH year end", kind: "FREEZE", startsAt: new Date("2030-12-20T00:00:00Z"), durationMinutes: 14 * 24 * 60, timeZone: "UTC" },
    });
    const sched = { scheduledStart: new Date("2030-12-24T10:00:00Z"), scheduledEnd: new Date("2030-12-24T12:00:00Z") };
    await expect(createChange({ title: "INTCH Holiday patching", workflowId: normal, ...sched }, owner, APPROVER)).rejects.toThrow(/freeze window/);
    const { conflicts } = await createChange({ title: "INTCH Urgent fix", changeTypeId: emergencyType, ...sched }, owner);
    expect(conflicts?.freezes).toHaveLength(0);
    await saveSetting("itsm", { ...savedItsm, freezeBehaviour: "WARN" });
    const warned = await createChange({ title: "INTCH Holiday patching", workflowId: normal, ...sched }, owner, APPROVER);
    expect(warned.conflicts?.freezes).toHaveLength(1);
    await expect(createChange({ title: "INTCH Bad dates", workflowId: normal, scheduledStart: sched.scheduledEnd, scheduledEnd: sched.scheduledStart }, owner, APPROVER)).rejects.toThrow(/after the start/);
  });

  it("ignores a workflow picked by a non-approver and follows the change type", async () => {
    const major = (await db.changeType.findUniqueOrThrow({ where: { name: "Major" } })).id;
    const std = (await db.changeType.findUniqueOrThrow({ where: { name: "Standard" } })).id;
    const { change } = await createChange({ title: "INTCH Sneaky standard", changeTypeId: major, workflowId: standard }, owner);
    const wf = await db.changeWorkflow.findUniqueOrThrow({ where: { id: change.workflowId } });
    expect(wf.stages).toContain("cab");
    // Switching the type in submission brings that type's workflow, which always includes CAB
    // (even the Standard type: skipping CAB takes a pre-approved template or an approver).
    await updateChange(change.id, { changeTypeId: std }, owner);
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id }, include: { workflow: true } })).workflow.stages).toContain("cab");
    await updateChange(change.id, { changeTypeId: major, workflowId: standard }, owner);
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id }, include: { workflow: true } })).workflow.stages).toContain("cab");
    // After submission the type is fixed for non-approvers.
    await advanceStage(change.id, null, owner);
    await expect(updateChange(change.id, { changeTypeId: std }, owner)).rejects.toThrow(/only change during submission/);
  });

  it("guards against a stale double move, and cancels with a reason", async () => {
    const { change } = await createChange({ title: "INTCH Double click", workflowId: standard }, owner, APPROVER);
    const results = await Promise.allSettled([advanceStage(change.id, null, owner), advanceStage(change.id, null, owner)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await stageOf(change.id)).stage).toBe("implementation");
    await expect(cancelChange(change.id, " ", owner)).rejects.toThrow(/why/);
    await cancelChange(change.id, "Vendor withdrew the patch.", owner);
    expect(await stageOf(change.id)).toMatchObject({ stage: "close", key: "close.cancelled" });
  });
});
