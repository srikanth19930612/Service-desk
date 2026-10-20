// Phase 39: change and release roles with per-stage View / Edit / Approve, and stage sign-offs.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeWhereFor } from "@/lib/changes/scope";
import { advanceStage, approveChangeStage, createChange, sendBack, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { pendingApprovalCount } from "@/lib/my-approvals";
import type { Grant } from "@/lib/permissions";
import { advanceRelease, approveReleaseStage, createRelease } from "@/lib/releases/service";
import { holdersOfKeys, normalizeStagePermissions, pendingSignOffs, stageRights, stageSignOff, syncRoleHolders } from "@/lib/stage-roles";

const MARK = "@p39.int.test";
const P = "INTP39 ";
type Who = { id: string; name: string; type: "user" };
let owner: Who;
let approver: Who;
let implementer: Who;
let groupie: Who;
let requester: Who;
let standard: string;
let normal: string;

async function cleanup() {
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: changes.map((c) => c.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Release", entityId: { in: releases.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Release", entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P39 ${n}`, userType } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  owner = await mk("owner");
  approver = await mk("approver");
  implementer = await mk("implementer");
  groupie = await mk("groupie");
  requester = await mk("requester", "REQUESTER");
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  normal = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const APPROVER = { canChooseWorkflow: true };
/** The usual technician's change grants: edit within their group, plus own records. */
const groupEdit = (id: string, extra: Grant[] = []) => ({ id, groupIds: [], siteIds: [], grants: [{ module: "changes", action: "view", scope: "ALL" as const }, { module: "changes", action: "edit", scope: "GROUP" as const }, ...extra] });

describe("the built-in roles", () => {
  it("are Setup rows with the reference's grids", async () => {
    const change = await db.stageRole.findMany({ where: { module: "CHANGE", systemKey: { not: null } } });
    const release = await db.stageRole.findMany({ where: { module: "RELEASE", systemKey: { not: null } } });
    expect(change.map((r) => r.key).sort()).toEqual(["approver", "cab", "implementer", "lineManager", "manager", "owner", "requester", "reviewer", "uatOwner"]);
    expect(release.map((r) => r.key).sort()).toEqual(["devHead", "engineer", "manager", "qaManager", "requester", "reviewer", "uatOwner"]);
    const ownerGrid = normalizeStagePermissions("CHANGE", change.find((r) => r.key === "owner")!.permissions);
    expect(ownerGrid.implementation).toEqual({ view: true, edit: true, approve: true });
    expect(ownerGrid.submission).toEqual({ view: true, edit: true, approve: false });
    expect(normalizeStagePermissions("CHANGE", { planning: { approve: true } }).planning.view).toBe(true);
  });
});

describe("stage rights", () => {
  it("let role holders edit only the stages their roles allow; others keep their module rights", async () => {
    const { change } = await createChange({ title: `${P}Patch servers`, workflowId: standard, ownerId: owner.id, implementerId: implementer.id }, owner, APPROVER);
    // The implementer edits implementation only, not submission.
    const impl = (await stageRights(groupEdit(implementer.id), "CHANGE", change.id))!;
    expect(impl.holder).toBe(true);
    expect(impl.canEdit("submission")).toBe(false);
    expect(impl.canEdit("implementation")).toBe(true);
    // Someone in the group without a role keeps editing as before; edit at ALL is never limited.
    expect((await stageRights(groupEdit(groupie.id), "CHANGE", change.id))!.canEdit("submission")).toBe(true);
    const all = { ...groupEdit(implementer.id), grants: [{ module: "changes", action: "edit", scope: "ALL" as const }] };
    expect((await stageRights(all, "CHANGE", change.id))!.canEdit("submission")).toBe(true);
    // Raising a change (the Requester role) never narrows what a technician may do with it.
    const { change: raised } = await createChange({ title: `${P}Raised by a technician`, workflowId: standard }, groupie, APPROVER);
    const raiser = (await stageRights(groupEdit(groupie.id), "CHANGE", raised.id))!;
    expect(raiser.holder).toBe(false);
    expect(raiser.canEdit("implementation")).toBe(true);
  });

  it("let the owner edit earlier stages until the CAB approves", async () => {
    const { change } = await createChange({ title: `${P}Core upgrade`, workflowId: normal, ownerId: owner.id }, owner, APPROVER);
    await db.change.update({ where: { id: change.id }, data: { stage: "implementation" } });
    expect((await stageRights(groupEdit(owner.id), "CHANGE", change.id))!.canEdit("planning")).toBe(true);
    await db.change.update({ where: { id: change.id }, data: { cabStatus: "APPROVED" } });
    expect((await stageRights(groupEdit(owner.id), "CHANGE", change.id))!.canEdit("planning")).toBe(false);
  });
});

describe("stage sign-offs", () => {
  it("hold a change in submission until the change approver signs it off", async () => {
    const { change } = await createChange({ title: `${P}New VPN`, workflowId: standard, ownerId: owner.id, approverId: approver.id }, owner, APPROVER);
    expect((await stageSignOff("CHANGE", change.id))).toMatchObject({ needed: true, approverIds: [approver.id], given: null });
    expect((await pendingSignOffs(approver.id)).map((p) => p.id)).toContain(change.id);
    expect(await pendingApprovalCount(approver.id)).toBeGreaterThan(0);
    await expect(advanceStage(change.id, null, owner)).rejects.toThrow(/waits for a sign-off by P39 approver/);
    await expect(approveChangeStage(change.id, null, owner)).rejects.toThrow(/cannot sign off/);
    await approveChangeStage(change.id, "Looks fine.", approver);
    expect((await pendingSignOffs(approver.id)).map((p) => p.id)).not.toContain(change.id);
    await advanceStage(change.id, null, owner);
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id } })).stage).toBe("implementation");

    // The owner may approve implementation: moving on signs it off.
    await advanceStage(change.id, null, owner);
    expect(await db.stageApproval.count({ where: { changeId: change.id, stage: "implementation", userId: owner.id } })).toBe(1);

    // Going back clears the sign-offs of the stages it goes back over.
    const { change: c2 } = await createChange({ title: `${P}Rollback test`, workflowId: standard, ownerId: owner.id, approverId: approver.id }, owner, APPROVER);
    await approveChangeStage(c2.id, null, approver);
    await advanceStage(c2.id, null, owner);
    await sendBack(c2.id, "submission", "Needs more detail.", owner);
    expect(await db.stageApproval.count({ where: { changeId: c2.id } })).toBe(0);
  });

  it("gate releases the same way", async () => {
    const release = await createRelease({ title: `${P}Payroll 5.1`, managerId: owner.id, qaManagerId: approver.id }, owner);
    await db.release.update({ where: { id: release.id }, data: { stage: "testing" } });
    await expect(advanceRelease(release.id, null, owner)).rejects.toThrow(/Testing stage waits for a sign-off/);
    await approveReleaseStage(release.id, null, approver);
    await advanceRelease(release.id, null, owner);
    expect((await db.release.findUniqueOrThrow({ where: { id: release.id } })).stage).toBe("uat");
  });
});

describe("custom roles", () => {
  it("are held on the record, count as own, get status emails and follow who may play them", async () => {
    const role = await db.stageRole.create({
      data: { module: "CHANGE", key: "role_intp39_security", name: `${P}Security reviewer`, playedBy: "TECHNICIANS", permissions: { submission: { view: true, approve: true } } },
    });
    const { change } = await createChange({ title: `${P}Open port 443`, workflowId: standard, ownerId: owner.id }, owner, APPROVER);
    // A technicians-only role cannot go to a requester.
    await expect(db.$transaction((tx) => syncRoleHolders(tx, "CHANGE", change.id, { [role.id]: requester.id }))).rejects.toThrow("Check the highlighted fields");
    await updateChange(change.id, {}, owner, { roles: { [role.id]: groupie.id } });
    expect(await db.changeRoleHolder.count({ where: { changeId: change.id, roleId: role.id, userId: groupie.id } })).toBe(1);
    // Holding it makes the change the person's own, and their role's grid applies.
    const own = { id: groupie.id, groupIds: [], siteIds: [], grants: [{ module: "changes", action: "view", scope: "OWN" as const }] };
    expect(await db.change.count({ where: { AND: [changeWhereFor(own, "view")!, { id: change.id }] } })).toBe(1);
    expect(await holdersOfKeys("CHANGE", change.id, ["role_intp39_security"])).toEqual([groupie.id]);
    expect(await stageSignOff("CHANGE", change.id)).toMatchObject({ needed: true, approverIds: [groupie.id] });
    // Taking it off clears the hold.
    await updateChange(change.id, {}, owner, { roles: { [role.id]: null } });
    expect(await db.changeRoleHolder.count({ where: { changeId: change.id } })).toBe(0);
    expect((await stageSignOff("CHANGE", change.id))!.needed).toBe(false);
  });
});
