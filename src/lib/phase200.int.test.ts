// Phase 200: Send notification on changes and releases, as in the reference: the form's choices
// (the record's roles with who holds them, the people related to it), one email to the ticked
// roles, groups and typed addresses with Cc and Bcc, each address once and active people only,
// the history, the refusals, and the Conversations tab listing it with the notes and system mails.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { saveProject } from "@/lib/projects/service";
import { recordConversations } from "@/lib/record-conversations";
import { NOTIFICATION_TYPE, notifyChoices, pickedAddresses, sendRecordNotification, SYSTEM_TYPE } from "@/lib/record-notifications";
import { createRelease, trashRelease } from "@/lib/releases/service";
import { ownerPathFor } from "@/lib/work/access";
import { addNote, WorkError } from "@/lib/work/items";

const MARK = "@p200.int.test";
const P = "INTP200 ";
const NAMES = ["tech", "reader", "mgr", "eng", "gone", "member", "sponsor", "reqr", "reqtech", "chowner", "probtech", "projowner", "msowner", "cabber", "owner"] as const;
type Name = (typeof NAMES)[number];
const u = {} as Record<Name, { id: string; name: string; email: string }>;
const ids = {} as Record<"release" | "change" | "sponsorKey" | "cabKey", string>;
const g = (module: string, actions: string[]): Grant[] => actions.map((action) => ({ module, action, scope: "ALL" as const }));
const as = (n: Name, grants: Grant[]): CurrentUser => ({ id: u[n].id, email: u[n].email, name: u[n].name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const actor = (n: Name = "tech") => ({ id: u[n].id, name: u[n].name, type: "user" as const });
const mail = (n: Name) => u[n].email;
const send = (kind: "change" | "release", input: Record<string, unknown>) => sendRecordNotification(kind, ids[kind], { subject: `${P}Heads up`, message: "The window moved.", ...input }, actor());
const sentMails = (id: string) => db.emailMessage.findMany({ where: { entityId: id, entityType: { in: [NOTIFICATION_TYPE.change, NOTIFICATION_TYPE.release] } }, orderBy: { createdAt: "asc" } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((x) => x.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const records = [...releases, ...changes, ...problems, ...projects].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: records } }, { subject: { startsWith: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.cab.deleteMany({ where: { name: { startsWith: P } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

async function request(subject: string, requesterId: string, technicianId: string) {
  const last = await db.request.aggregate({ _max: { number: true } });
  const statusId = (await db.status.findFirstOrThrow({ where: { systemKey: "open" } })).id;
  return db.request.create({ data: { number: (last._max.number ?? 0) + 1, kind: "INCIDENT", subject: `${P}${subject}`, requesterId, technicianId, statusId } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of NAMES) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P200 ${n}`, userType: n === "reqr" ? "REQUESTER" : "TECHNICIAN", isActive: n !== "gone" } });
    u[n] = { id: x.id, name: x.name, email: x.email };
  }
  const a = actor();
  // A release with roles (one held by someone no longer active), a custom role, a group, and links.
  const group = await db.technicianGroup.create({ data: { name: `${P}Release team`, members: { create: [{ userId: u.member.id }, { userId: u.gone.id }] } } });
  const release = await createRelease({ title: `${P}Directory upgrade` }, a);
  ids.release = release.id;
  await db.release.update({ where: { id: release.id }, data: { managerId: u.mgr.id, engineerId: u.eng.id, reviewerId: u.gone.id, groupId: group.id } });
  ids.sponsorKey = `role_intp200_sponsor_${Date.now().toString(36)}`;
  const sponsor = await db.stageRole.create({ data: { module: "RELEASE", key: ids.sponsorKey, name: `${P}Sponsor`, sortOrder: 9000 } });
  await db.releaseRoleHolder.create({ data: { releaseId: release.id, roleId: sponsor.id, userId: u.sponsor.id } });
  const req = await request("Directory slow", u.reqr.id, u.reqtech.id);
  await db.requestRelease.create({ data: { requestId: req.id, releaseId: release.id, kind: "INITIATED" } });
  // A request the release caused is not one that initiated it.
  const caused = await request("After the upgrade", u.gone.id, u.tech.id);
  await db.requestRelease.create({ data: { requestId: caused.id, releaseId: release.id, kind: "CAUSED" } });
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const linkedChange = (await createChange({ title: `${P}Schema change`, workflowId: standard }, a, { canChooseWorkflow: true })).change;
  await db.change.update({ where: { id: linkedChange.id }, data: { ownerId: u.chowner.id } });
  await db.releaseChangeLink.create({ data: { releaseId: release.id, changeId: linkedChange.id } });
  // A linked change in the trash does not count.
  const trashed = (await createChange({ title: `${P}Old change`, workflowId: standard }, a, { canChooseWorkflow: true })).change;
  await db.change.update({ where: { id: trashed.id }, data: { ownerId: u.tech.id, isDeleted: true } });
  await db.releaseChangeLink.create({ data: { releaseId: release.id, changeId: trashed.id } });
  const problem = await createProblem({ title: `${P}Directory timeouts` }, a);
  await db.problem.update({ where: { id: problem.id }, data: { technicianId: u.probtech.id } });
  await db.releaseProblemLink.create({ data: { releaseId: release.id, problemId: problem.id, kind: "INITIATED" } });
  const project = await saveProject(null, { title: `${P}Identity`, ownerId: u.projowner.id }, a);
  const milestone = await db.projectMilestone.create({ data: { projectId: project.id, title: `${P}Pilot`, ownerId: u.msowner.id } });
  await db.releaseProjectLink.create({ data: { releaseId: release.id, projectId: project.id } });
  await db.releaseMilestoneLink.create({ data: { releaseId: release.id, milestoneId: milestone.id } });

  // A change with an owner, a CAB, a request and a problem, a release and a project.
  const cab = await db.cab.create({ data: { name: `${P}Board`, members: { create: [{ userId: u.cabber.id }] } } });
  const change = (await createChange({ title: `${P}Rotate keys`, workflowId: standard }, a, { canChooseWorkflow: true })).change;
  ids.change = change.id;
  await db.change.update({ where: { id: change.id }, data: { ownerId: u.owner.id, cabId: cab.id } });
  ids.cabKey = (await db.stageRole.findFirstOrThrow({ where: { module: "CHANGE", systemKey: "cab" } })).key;
  await db.changeRequestLink.create({ data: { changeId: change.id, requestId: req.id, relation: "INITIATED" } });
  await db.changeProblemLink.create({ data: { changeId: change.id, problemId: problem.id } });
  await db.releaseChangeLink.create({ data: { releaseId: release.id, changeId: change.id } });
  await db.projectChange.create({ data: { projectId: project.id, changeId: change.id, kind: "CAUSED" } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the form's choices", () => {
  it("are the release's roles with who holds them (active people only) and the people related to it", async () => {
    const c = await notifyChoices("release", ids.release);
    const role = (key: string) => c.roles.find((r) => r.key === key);
    expect(role("manager")?.people).toEqual(["P200 mgr"]);
    expect(role("engineer")?.people).toEqual(["P200 eng"]);
    expect(role("reviewer")?.people).toEqual([]);
    expect(role(ids.sponsorKey)).toEqual({ key: ids.sponsorKey, label: `${P}Sponsor`, people: ["P200 sponsor"] });
    expect(Object.fromEntries(c.groups.map((x) => [x.key, x.count]))).toEqual({
      groupMembers: 1,
      requestRequesters: 1,
      requestTechnicians: 1,
      changeOwners: 2,
      problemTechnicians: 1,
      projectOwners: 1,
      milestoneOwners: 1,
    });
    expect(c.groups[0].label).toBe("Group members");
  });

  it("are the change's roles, its CAB members among them, and its own related people", async () => {
    const c = await notifyChoices("change", ids.change);
    expect(c.roles.find((r) => r.key === "owner")?.people).toEqual(["P200 owner"]);
    expect(c.roles.find((r) => r.key === ids.cabKey)).toEqual({ key: ids.cabKey, label: "CAB members", people: ["P200 cabber"] });
    expect(Object.fromEntries(c.groups.map((x) => [x.key, x.count]))).toEqual({ groupMembers: 0, requestRequesters: 1, requestTechnicians: 1, problemTechnicians: 1, releaseManagers: 1, projectOwners: 1 });
  });

  it("reach the people they name, and All roles every role's holders", async () => {
    // The release was created by the technician, who is its requester; the reviewer is no longer active.
    expect((await pickedAddresses("release", ids.release, { roles: ["all"], groups: [] })).sort()).toEqual([mail("eng"), mail("mgr"), mail("sponsor"), mail("tech")].sort());
    expect(await pickedAddresses("release", ids.release, { roles: ["reviewer", "no-such-role"], groups: [] })).toEqual([]);
    expect((await pickedAddresses("release", ids.release, { roles: [], groups: ["requestRequesters", "requestTechnicians", "problemTechnicians", "projectOwners", "milestoneOwners"] })).sort()).toEqual(
      [mail("reqr"), mail("reqtech"), mail("probtech"), mail("projowner"), mail("msowner")].sort(),
    );
    expect((await pickedAddresses("change", ids.change, { roles: [ids.cabKey], groups: ["releaseManagers"] })).sort()).toEqual([mail("cabber"), mail("mgr")].sort());
  });
});

describe("sending a notification", () => {
  it("sends one email to the ticked roles, groups and addresses, with Cc and Bcc each address once, and notes it in the history", async () => {
    const n = await send("release", {
      roles: ["manager", ids.sponsorKey],
      groups: ["groupMembers", "milestoneOwners", "junk"],
      to: " Outside@Example.com ",
      cc: `${mail("mgr")}, cc1@example.com`,
      bcc: "bcc1@example.com; cc1@example.com",
    });
    expect(n).toBe(7);
    const [m] = await sentMails(ids.release);
    expect(m.entityType).toBe(NOTIFICATION_TYPE.release);
    expect(m.subject).toBe(`${P}Heads up`);
    expect(m.textBody).toBe("The window moved.");
    expect([...m.toAddresses].sort()).toEqual([mail("mgr"), mail("sponsor"), mail("member"), mail("msowner"), "outside@example.com"].sort());
    expect(m.ccAddresses).toEqual(["cc1@example.com"]);
    expect(m.bccAddresses).toEqual(["bcc1@example.com"]);
    const log = await db.auditLog.findMany({ where: { entityType: "Release", entityId: ids.release, action: "release.notified" } });
    expect(log).toHaveLength(1);
    expect(log[0].actorId).toBe(u.tech.id);
    expect(log[0].changes).toEqual({ detail: `${P}Heads up (7 recipients)` });
  });

  it("sends a change's to its CAB members and the managers of its releases", async () => {
    expect(await send("change", { roles: [ids.cabKey, "owner"], groups: ["releaseManagers"] })).toBe(3);
    const [m] = await sentMails(ids.change);
    expect(m.entityType).toBe(NOTIFICATION_TYPE.change);
    expect([...m.toAddresses].sort()).toEqual([mail("cabber"), mail("owner"), mail("mgr")].sort());
    expect(await db.auditLog.count({ where: { entityType: "Change", entityId: ids.change, action: "change.notified" } })).toBe(1);
  });

  it("refuses a notification with nobody in To, a bad address, no subject or message, or too many people, sending nothing", async () => {
    const before = (await sentMails(ids.release)).length;
    const refused = async (input: Record<string, unknown>) => {
      const err = await send("release", input).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(WorkError);
      return err as WorkError;
    };
    expect((await refused({ cc: "cc1@example.com" })).fieldErrors).toEqual({ to: ["Choose at least one recipient for To."] });
    expect((await refused({ roles: ["reviewer"] })).message).toBe("Nobody is in the roles or groups you ticked. Tick others or type an address for To.");
    expect((await refused({ to: "ann@example.com, not-an-address", bcc: "@nowhere" })).fieldErrors).toEqual({ to: ["Not an email address: not-an-address."], bcc: ["Not an email address: @nowhere."] });
    expect((await refused({ to: "ann@example.com", subject: " ", message: "" })).fieldErrors).toEqual({ subject: ["Enter a subject."], message: ["Enter a message."] });
    const many = Array.from({ length: 101 }, (_, i) => `p${i}@example.com`).join(",");
    expect((await refused({ to: many })).message).toBe("A notification goes to at most 100 people; this one would reach 101.");
    expect((await sentMails(ids.release)).length).toBe(before);
  });

  it("is for people who may add the record's notes, and never on a record in the trash", async () => {
    const owner = { kind: "release" as const, id: ids.release };
    expect(await ownerPathFor(as("tech", g("releases", ["view", "edit"])), owner)).toMatch(/^\/releases\/\d+$/);
    expect(await ownerPathFor(as("reader", g("releases", ["view"])), owner)).toBeNull();
    const old = await createRelease({ title: `${P}Old release` }, actor());
    await trashRelease(old.id, actor());
    const err = await sendRecordNotification("release", old.id, { to: "ann@example.com", subject: "S", message: "M" }, actor()).catch((e: unknown) => e);
    expect((err as WorkError).message).toBe("This release is in the trash.");
    const gone = await sendRecordNotification("release", "no-such-release", { to: "ann@example.com", subject: "S", message: "M" }, actor()).catch((e: unknown) => e);
    expect((gone as WorkError).message).toBe("That release no longer exists.");
  });
});

describe("the Conversations tab", () => {
  it("lists the notification (To and Cc, never Bcc), the notes and, when asked, the system mails", async () => {
    await addNote({ kind: "release", id: ids.release }, `${P}Dry run went well.`, actor());
    await db.emailMessage.create({ data: { direction: "OUTBOUND", status: "SENT", fromAddress: "desk@example.com", toAddresses: [mail("eng")], subject: `${P}Status changed`, textBody: "Now in planning.", entityType: SYSTEM_TYPE.release, entityId: ids.release, messageId: `<p200.${Date.now()}@example.com>` } });
    const src = { owner: { kind: "release" as const, id: ids.release }, notification: NOTIFICATION_TYPE.release, system: SYSTEM_TYPE.release };
    const all = await recordConversations(src, { emails: true, system: true, notes: true });
    expect(all.map((e) => e.kind)).toEqual(["email", "note", "system"]);
    const email = all[0] as Extract<(typeof all)[number], { kind: "email" | "system" }>;
    expect(email.to).toContain("cc1@example.com");
    expect(email.to).not.toContain("bcc1@example.com");
    expect((await recordConversations(src, { emails: true, system: false, notes: false })).map((e) => e.kind)).toEqual(["email"]);
    expect((await recordConversations(src, { emails: false, system: false, notes: true })).map((e) => e.kind)).toEqual(["note"]);
    expect(await recordConversations(src, { emails: false, system: false, notes: false })).toEqual([]);
  });
});
