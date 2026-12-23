// Phase 404: the Standard change request workflow. A change raised with it is walked down every
// path of the workflow as it was drawn: the line manager approves or rejects, the CAB approves or
// rejects, the implementation is completed or backed out, the review is completed or failed, and
// the change closes. The workflow is added under a name of this test's own, for a change type of
// its own, so the desk's workflows and types stay as they are.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideChangeApproval } from "@/lib/changes/approvals";
import { parseFlow } from "@/lib/changes/flow";
import { advanceStage, cancelChange, castVote, createChange, sendBack, setStatus, updateChange, type ChangeActor } from "@/lib/changes/service";
import { installStandardChangeFlow } from "@/lib/changes/standard-flow";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p404.int.test";
const P = "INTP404 ";
const FLOW = `${P}Standard change request`;
const people: Record<string, { id: string; name: string }> = {};
const as = (key: string): ChangeActor => ({ id: people[key].id, name: people[key].name, type: "user" });
let typeId: string;
let cabId: string;
let workflowId: string;
let savedItsm: Awaited<ReturnType<typeof getSetting<"itsm">>>;
let savedApprovals: Awaited<ReturnType<typeof getSetting<"approvals">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = (await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes } } });
  await db.change.deleteMany({ where: { id: { in: changes } } });
  await db.changeType.deleteMany({ where: { name: { startsWith: P } } });
  // The workflow, then the statuses it brought that nothing else lists or uses.
  const wf = await db.changeWorkflow.findUnique({ where: { name: FLOW } });
  if (wf) {
    await db.changeWorkflow.delete({ where: { id: wf.id } });
    const others = (await db.changeWorkflow.findMany({ select: { flow: true } })).flatMap((w) => parseFlow(w.flow)?.statusIds ?? []);
    const mine = (parseFlow(wf.flow)?.statusIds ?? []).filter((id) => !others.includes(id));
    await db.stageStatus.deleteMany({ where: { id: { in: mine }, listedOnly: true, changes: { none: {} } } });
  }
  await db.cab.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const statusId = async (stage: string, name: string) => (await db.stageStatus.findUniqueOrThrow({ where: { module_stage_name: { module: "CHANGE", stage, name } } })).id;
const at = async (id: string) => {
  const c = await db.change.findUniqueOrThrow({ where: { id }, include: { status: true } });
  return { stage: c.stage, status: c.status.name, cab: c.cabStatus, closed: Boolean(c.completedAt) };
};
const history = async (id: string) => (await db.auditLog.findMany({ where: { entityType: "Change", entityId: id }, orderBy: { createdAt: "asc" } })).map((h) => h.action);
const level = (changeId: string) => db.changeApprovalLevel.findFirstOrThrow({ where: { changeId, name: "Line Manager Approval" }, orderBy: { createdAt: "desc" }, include: { approvals: true } });
const vote = (changeId: string) => db.cabVote.findFirstOrThrow({ where: { approverId: people.cab.id, round: { changeId, isCurrent: true } } });

const PLAN = { description: "Replace the core switch", rolloutPlan: "Swap at night", backoutPlan: "Put the old switch back", scheduledStart: new Date("2031-03-04T22:00:00Z"), scheduledEnd: new Date("2031-03-05T02:00:00Z") };

/** A change of the test's type, planned and with its people. */
async function planned(title: string) {
  const { change } = await createChange({ title: `${P}${title}`, changeTypeId: typeId, ownerId: people.owner.id }, as("owner"));
  await updateChange(change.id, { ...PLAN, lineManagerId: people.lm.id, cabId }, as("owner"));
  return change.id;
}
/** On to "Submitted for Review", where the line manager is asked. */
async function submitted(title: string) {
  const id = await planned(title);
  await setStatus(id, await statusId("planning", "Submitted for Review"), null, as("owner"));
  return id;
}
/** Through the line manager and the CAB, into Implementation. */
async function implementing(title: string) {
  const id = await submitted(title);
  await decideChangeApproval((await level(id)).approvals[0].id, "APPROVED", null, as("lm"));
  await castVote((await vote(id)).id, "APPROVED", null, as("cab"));
  return id;
}

beforeAll(async () => {
  await cleanup();
  savedItsm = await getSetting("itsm");
  savedApprovals = await getSetting("approvals");
  await saveSetting("itsm", { ...savedItsm, changeRequireClosureCode: false, cabRule: "ANY" });
  await saveSetting("approvals", { ...savedApprovals, requireComments: false });
  for (const key of ["owner", "lm", "cab"]) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P404 ${key}`, userType: "TECHNICIAN" } });
    people[key] = { id: u.id, name: u.name };
  }
  cabId = (await db.cab.create({ data: { name: `${P}board`, members: { create: [{ userId: people.cab.id }] } } })).id;
  typeId = (await db.changeType.create({ data: { name: `${P}Standard` } })).id;
  const added = await installStandardChangeFlow({ name: FLOW, changeTypeId: typeId });
  expect(added.state).toBe("added");
  workflowId = added.workflowId;
});

afterAll(async () => {
  await saveSetting("itsm", savedItsm);
  await saveSetting("approvals", savedApprovals);
  await cleanup();
  await db.$disconnect();
});

describe("the Standard change request workflow", () => {
  it("is added once, for the change type picked, with statuses of its own", async () => {
    expect((await db.changeType.findUniqueOrThrow({ where: { id: typeId } })).workflowId).toBe(workflowId);
    const wf = await db.changeWorkflow.findUniqueOrThrow({ where: { id: workflowId } });
    expect(wf.stages).toEqual(["submission", "planning", "cab", "implementation", "review", "close"]);
    const flow = parseFlow(wf.flow)!;
    expect(flow.steps).toHaveLength(7);
    const listed = await db.stageStatus.findMany({ where: { id: { in: flow.statusIds } } });
    expect(listed.filter((s) => s.stage === "planning").map((s) => s.name).sort()).toEqual(["Approved", "Planning In Progress", "Rejected", "Requested for Information", "Submitted for Review"]);
    // The desk stays quiet to customers: none of the statuses it brought mails the requester.
    expect(listed.filter((s) => s.listedOnly).some((s) => s.notifyRoles.includes("requester"))).toBe(false);
    expect(await installStandardChangeFlow({ name: FLOW })).toEqual({ state: "exists", workflowId });
  });

  it("walks a change from Requested to Completed", async () => {
    const { change } = await createChange({ title: `${P}Core switch`, changeTypeId: typeId, ownerId: people.owner.id }, as("owner"));
    // Requested leads to Planning by itself.
    expect(await at(change.id)).toMatchObject({ stage: "planning", status: "Planning In Progress" });
    expect(change.workflowId).toBe(workflowId);

    // "Is the change request complete? Is there a backout plan?"
    const review = await statusId("planning", "Submitted for Review");
    // Each missing field is named with where it is filled in: the plan is on the Planning tab, not on Edit.
    await expect(setStatus(change.id, review, null, as("owner"))).rejects.toThrow(
      "Is the change request complete? Is there a backout plan? Fill in Description, Scheduled start, Scheduled end, CAB, Line manager (Edit) and Rollout plan, Backout plan (Planning tab) before Submitted for Review.",
    );
    await updateChange(change.id, { ...PLAN, lineManagerId: people.lm.id, cabId }, as("owner"));
    await setStatus(change.id, review, null, as("owner"));

    // Line Manager Approval is asked as an approval of the stage, with its email.
    const asked = await level(change.id);
    expect(asked).toMatchObject({ stage: "planning", status: "PENDING", isActive: true, flowStepId: "line-manager" });
    expect(asked.approvals.map((a) => a.approverId)).toEqual([people.lm.id]);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: change.id, subject: { startsWith: "Approval needed" } } });
    expect(mail.toAddresses).toEqual([`lm${MARK}`]);
    await expect(advanceStage(change.id, null, as("owner"))).rejects.toThrow("This change waits for Line Manager Approval.");

    // Approved: on to CAB evaluation, where the CAB votes.
    await decideChangeApproval(asked.approvals[0].id, "APPROVED", null, as("lm"));
    expect(await at(change.id)).toMatchObject({ stage: "cab", status: "Approval Pending", cab: "PENDING" });
    await expect(advanceStage(change.id, null, as("owner"))).rejects.toThrow(/CAB has not approved/);

    // CAB approved: Approved, then Implementation by itself.
    expect(await castVote((await vote(change.id)).id, "APPROVED", null, as("cab"))).toEqual({ settled: true, outcome: "APPROVED" });
    expect(await at(change.id)).toMatchObject({ stage: "implementation", status: "In Progress", cab: "APPROVED" });
    // Implementation is left by its statuses, not by the plain move.
    await expect(advanceStage(change.id, null, as("owner"))).rejects.toThrow("In this workflow a change leaves Implementation by its status. Set the status instead.");

    await setStatus(change.id, await statusId("implementation", "On Hold"), "Waiting for the part", as("owner"));
    expect(await at(change.id)).toMatchObject({ stage: "implementation", status: "On Hold" });
    await setStatus(change.id, await statusId("implementation", "Completed"), null, as("owner"));
    expect(await at(change.id)).toMatchObject({ stage: "review", status: "In Progress" });

    await setStatus(change.id, await statusId("review", "Completed"), "Went well", as("owner"));
    expect(await at(change.id)).toMatchObject({ stage: "close", status: "Completed", closed: true });
    const steps = await history(change.id);
    expect(steps.filter((a) => a === "change.stage")).toHaveLength(5);
    expect(steps).toContain("cab.approved");
    expect(steps).not.toContain("change.flow_held");
  });

  it("cancels the change when the line manager rejects", async () => {
    const id = await submitted("Rejected by the line manager");
    const asked = await level(id);
    await decideChangeApproval(asked.approvals[0].id, "REJECTED", "Not this quarter", as("lm"));
    expect(await at(id)).toMatchObject({ stage: "close", status: "Cancelled", closed: true });
    expect((await db.change.findUniqueOrThrow({ where: { id } })).statusComment).toBe("Line Manager Approval: rejected.");
    expect(await history(id)).toContain("change.cancelled");
    // No CAB was asked.
    expect(await db.cabRound.count({ where: { changeId: id } })).toBe(0);
  });

  it("rests on Rejected when the CAB rejects, to be sent back or cancelled", async () => {
    const id = await submitted("Rejected by the CAB");
    await decideChangeApproval((await level(id)).approvals[0].id, "APPROVED", null, as("lm"));
    expect(await castVote((await vote(id)).id, "REJECTED", "Too risky", as("cab"))).toEqual({ settled: true, outcome: "REJECTED" });
    expect(await at(id)).toMatchObject({ stage: "cab", status: "Rejected", cab: "REJECTED", closed: false });
    await expect(advanceStage(id, null, as("owner"))).rejects.toThrow(/CAB has not approved/);

    // Sent back to Planning it starts over: the line manager is asked again, the CAB votes again.
    await sendBack(id, "planning", "Rework the plan", as("owner"));
    expect(await at(id)).toMatchObject({ stage: "planning", status: "Planning In Progress", cab: "NOT_REQUESTED" });
    await setStatus(id, await statusId("planning", "Submitted for Review"), null, as("owner"));
    const again = await level(id);
    expect(again).toMatchObject({ status: "PENDING", isActive: true });
    expect(await db.changeApprovalLevel.count({ where: { changeId: id, name: "Line Manager Approval" } })).toBe(2);
    await decideChangeApproval(again.approvals[0].id, "APPROVED", null, as("lm"));
    expect(await at(id)).toMatchObject({ stage: "cab", status: "Approval Pending", cab: "PENDING" });

    // Or cancelled from where it rests.
    await castVote((await vote(id)).id, "REJECTED", "Still too risky", as("cab"));
    await cancelChange(id, "The CAB said no", as("owner"));
    expect(await at(id)).toMatchObject({ stage: "close", status: "Cancelled", closed: true });
  });

  it("takes a backed-out implementation to a failed review, cancelled once someone confirms", async () => {
    const id = await implementing("Backed out");
    await setStatus(id, await statusId("implementation", "Back Out"), "The new switch dropped packets", as("owner"));
    // Back Out leads to Review: Failed by itself; cancelling waits for a person.
    expect(await at(id)).toMatchObject({ stage: "review", status: "Failed", closed: false });
    // Someone who may not close changes cannot take the step that closes it.
    await expect(advanceStage(id, null, as("owner"), { mayClose: false })).rejects.toThrow("This step closes the change, and you cannot close changes.");
    expect(await at(id)).toMatchObject({ stage: "review", status: "Failed", closed: false });
    await advanceStage(id, "Confirmed with the network team", as("owner"));
    expect(await at(id)).toMatchObject({ stage: "close", status: "Cancelled", closed: true });
  });

  it("fails a review by hand, and keeps the close for those who may close", async () => {
    const id = await implementing("Failed in review");
    await setStatus(id, await statusId("implementation", "Completed"), null, as("owner"));
    const done = await statusId("review", "Completed");
    // Completing the review completes the change, so it takes the right to close changes; nothing is kept of a refused move.
    await expect(setStatus(id, done, null, as("owner"), undefined, { mayClose: false })).rejects.toThrow("This step closes the change, and you cannot close changes.");
    expect(await at(id)).toMatchObject({ stage: "review", status: "In Progress" });
    await setStatus(id, await statusId("review", "Failed"), "Users could not log in", as("owner"));
    expect(await at(id)).toMatchObject({ stage: "review", status: "Failed", closed: false });
    await advanceStage(id, null, as("owner"));
    expect(await at(id)).toMatchObject({ stage: "close", status: "Cancelled", closed: true });
  });

  it("withdraws the line manager's approval when the change leaves Submitted for Review", async () => {
    const id = await submitted("Taken back");
    const asked = await level(id);
    await setStatus(id, await statusId("planning", "Planning In Progress"), "One more thing to add", as("owner"));
    expect(await db.changeApprovalLevel.count({ where: { changeId: id } })).toBe(0);
    expect(await history(id)).toContain("change.approval_withdrawn");
    await expect(decideChangeApproval(asked.approvals[0].id, "APPROVED", null, as("lm"))).rejects.toThrow("That approval no longer exists.");
    expect(await at(id)).toMatchObject({ stage: "planning", status: "Planning In Progress" });
  });

  it("leaves a note and waits when an approved change cannot go on, then moves when someone confirms", async () => {
    const id = await submitted("No CAB yet");
    await updateChange(id, { cabId: null }, as("owner"));
    await decideChangeApproval((await level(id)).approvals[0].id, "APPROVED", null, as("lm"));
    // The line manager's decision stands; the change stays for someone to give it a CAB.
    expect(await at(id)).toMatchObject({ stage: "planning", status: "Submitted for Review" });
    expect((await level(id)).status).toBe("APPROVED");
    const note = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "change.flow_held" } });
    expect(JSON.stringify(note.changes)).toContain("Not moved to CAB evaluation: Approval Pending. Choose a CAB with at least one active member");
    await expect(advanceStage(id, null, as("owner"))).rejects.toThrow(/Choose a CAB with at least one active member/);
    await updateChange(id, { cabId }, as("owner"));
    await advanceStage(id, null, as("owner"));
    expect(await at(id)).toMatchObject({ stage: "cab", status: "Approval Pending", cab: "PENDING" });
  });

  it("asks for a line manager before Line Manager Approval when the condition does not", async () => {
    const wf = await db.changeWorkflow.findUniqueOrThrow({ where: { id: workflowId } });
    const flow = parseFlow(wf.flow)!;
    // The condition is Setup's to change: here it no longer asks for the line manager.
    await db.changeWorkflow.update({ where: { id: workflowId }, data: { flow: { ...flow, conditions: flow.conditions.map((c) => ({ ...c, fields: c.fields.filter((f) => f !== "lineManagerId") })) } } });
    try {
      const { change } = await createChange({ title: `${P}No line manager`, changeTypeId: typeId, ownerId: people.owner.id }, as("owner"));
      await updateChange(change.id, { ...PLAN, cabId }, as("owner"));
      const review = await statusId("planning", "Submitted for Review");
      await expect(setStatus(change.id, review, null, as("owner"))).rejects.toThrow("Choose the line manager (Edit) before Line Manager Approval.");
      expect(await at(change.id)).toMatchObject({ stage: "planning", status: "Planning In Progress" });
    } finally {
      await db.changeWorkflow.update({ where: { id: workflowId }, data: { flow } });
    }
  });

  it("keeps its statuses to itself, and takes none of the others", async () => {
    const normal = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
    const { change } = await createChange({ title: `${P}On the normal workflow`, workflowId: normal, ownerId: people.owner.id }, as("owner"), { canChooseWorkflow: true });
    await advanceStage(change.id, null, as("owner"));
    expect((await at(change.id)).stage).toBe("planning");
    await expect(setStatus(change.id, await statusId("planning", "Submitted for Review"), null, as("owner"))).rejects.toThrow("That status is not available in this stage.");

    const mine = await planned("Only its own statuses");
    const plain = await db.stageStatus.findFirstOrThrow({ where: { module: "CHANGE", stage: "planning", listedOnly: false, isSystem: false, systemKey: null, isActive: true } });
    await expect(setStatus(mine, plain.id, null, as("owner"))).rejects.toThrow("That status is not available in this stage.");
  });
});
