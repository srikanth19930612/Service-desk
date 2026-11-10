// Phase 46: the reference's change notification rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { castVote, createChange, linkProblem, linkRequest, setStatus, unlinkProblem, unlinkRequest, updateChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { linkToProject, unlinkFromProject } from "@/lib/projects/links";
import { saveProject } from "@/lib/projects/service";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p46.int.test";
const P = "INTP46 ";
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
const EVENTS = ["change.created.picked", "change.closed.picked", "change.edited.afterCab", "change.approval.acted"];
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let workflowId: string;

const actorOf = (p: Person): ChangeActor => ({ id: p.id, name: p.name, type: "user" });
const mails = (who: string, subject: string) => db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { contains: subject } }, select: { subject: true, textBody: true } });
/** Sets a rule for the test, with a subject naming the event (the rows are restored afterwards). */
const setRule = (event: string, data: { enabled?: boolean; recipients?: string[] }) => {
  const known = { subject: "{{change.ref}} " + event, body: "{{actor.name}}", ...data };
  return db.notificationTemplate.upsert({ where: { event }, update: known, create: { event, enabled: true, ...known } });
};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const cids = changes.map((c) => c.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: uids } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...cids, ...reqs.map((r) => r.id), ...problems.map((p) => p.id), ...projects.map((p) => p.id)];
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { toAddresses: { hasSome: uids.length ? Object.values(people).map((p) => p.email) : [] } }] } });
  await db.change.deleteMany({ where: { id: { in: cids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.ci.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const name of ["actor", "picked", "owner", "manager", "approver", "cab", "ciowner", "ciportal", "projowner", "requester"]) people[name] = { id: "", name: `P46 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) {
    const userType = key === "requester" || key === "ciportal" ? "REQUESTER" : "TECHNICIAN";
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType } })).id;
  }
  workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newChange = async (title: string, extra: object = {}) =>
  (await createChange({ title: `${P}${title}`, workflowId, ownerId: people.owner.id, managerId: people.manager.id, approverId: people.approver.id, ...extra }, actorOf(people.actor), { canChooseWorkflow: true })).change;

describe("change notification rules", () => {
  it("tell the picked technicians of a new change, never the person who made it", async () => {
    await setRule("change.created.picked", { enabled: true, recipients: [people.picked.id, people.actor.id, people.requester.id] });
    const c = await newChange("New router");
    expect((await mails("picked", "change.created.picked")).length).toBe(1);
    expect((await mails("actor", "change.created.picked")).length).toBe(0);
    // A requester in the list is not a technician: left out.
    expect((await mails("requester", "change.created.picked")).length).toBe(0);
    expect(c.number).toBeGreaterThan(0);
  });

  it("tell the owner and the requester when records are linked and detached", async () => {
    const c = await newChange("Links");
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}VPN down`, requesterId: people.requester.id }, { id: people.actor.id, name: people.actor.name, type: "user" }, { source: "console" });
    await linkRequest(c.id, r.id, "CAUSED", actorOf(people.actor));
    const linked = await mails("requester", "is linked to a change");
    expect(linked.length).toBe(1);
    // A requester gets the portal address of their request, never the console's.
    expect(linked[0].textBody).toContain(`/portal/requests/${r.number}`);
    expect(linked[0].textBody).not.toContain("/changes/");
    await unlinkRequest(c.id, r.id, actorOf(people.actor));
    expect((await mails("requester", "no longer linked")).length).toBe(1);
    expect((await mails("owner", "detached")).length).toBe(1);
    const p = await createProblem({ title: `${P}Flapping link` }, { id: people.actor.id, name: people.actor.name, type: "user" });
    await linkProblem(c.id, p.id, actorOf(people.actor));
    await unlinkProblem(c.id, p.id, actorOf(people.actor));
    expect((await mails("owner", "detached")).length).toBe(2);
  });

  it("tell the project owner when a change is associated with the project or detached", async () => {
    const c = await newChange("Project link");
    const project = await saveProject(null, { title: `${P}Office move`, ownerId: people.projowner.id } as never, { id: people.actor.id, name: people.actor.name, type: "user" } as never);
    const actorUser: CurrentUser = { id: people.actor.id, email: people.actor.email, name: people.actor.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: [{ module: "changes", action: "view", scope: "ALL" }] };
    await linkToProject(project.id, "change", c.number, actorUser);
    await unlinkFromProject(project.id, "change", c.id, { id: people.actor.id, name: people.actor.name });
    expect((await mails("projowner", "associated")).length).toBe(1);
    expect((await mails("projowner", "detached")).length).toBe(1);
  });

  it("tell CI owners when downtime is scheduled, moved, extended to a new CI and canceled", async () => {
    const type = await db.ciType.findFirstOrThrow({ select: { id: true } });
    const ci1 = await db.ci.create({ data: { name: `${P}Core switch`, ciTypeId: type.id, ownerId: people.ciowner.id } });
    const ci2 = await db.ci.create({ data: { name: `${P}Badge server`, ciTypeId: type.id, ownerId: people.ciportal.id } });
    const start = new Date(Date.now() + 86_400_000);
    const c = await newChange("Downtime", { ciIds: [ci1.id], downtimeStart: start, downtimeEnd: new Date(start.getTime() + 3_600_000) });
    expect((await mails("ciowner", "Downtime scheduled")).length).toBe(1);
    await updateChange(c.id, { downtimeEnd: new Date(start.getTime() + 7_200_000) }, actorOf(people.actor));
    expect((await mails("ciowner", "Downtime scheduled")).length).toBe(2);
    await updateChange(c.id, { ciIds: [ci1.id, ci2.id] }, actorOf(people.actor));
    const toPortalOwner = await mails("ciportal", "Downtime scheduled");
    expect(toPortalOwner.length).toBe(1);
    // The CI owner who is not a technician gets no console link.
    expect(toPortalOwner[0].textBody).not.toContain("/changes/");
    expect((await mails("ciowner", "Downtime scheduled")).length).toBe(2);
    await updateChange(c.id, { downtimeStart: null, downtimeEnd: null }, actorOf(people.actor));
    expect((await mails("ciowner", "Downtime canceled")).length).toBe(1);
    expect((await mails("ciportal", "Downtime canceled")).length).toBe(1);
  });

  it("tell the picked roles of edits during or after CAB evaluation only", async () => {
    await setRule("change.edited.afterCab", { enabled: true, recipients: ["manager", "approver", "no-such-role"] });
    // A workflow with CAB evaluation; "after CAB" means at or past that stage in its own order.
    const withCab = await db.changeWorkflow.findFirstOrThrow({ where: { isActive: true, stages: { hasEvery: ["cab", "implementation"] } }, select: { id: true } });
    const c = await newChange("Edits", { workflowId: withCab.id });
    await updateChange(c.id, { title: `${P}Edits, renamed` }, actorOf(people.actor));
    expect((await mails("manager", "change.edited.afterCab")).length).toBe(0);
    await db.change.update({ where: { id: c.id }, data: { stage: "implementation" } });
    await updateChange(c.id, { title: `${P}Edits, renamed again` }, actorOf(people.actor));
    expect((await mails("manager", "change.edited.afterCab")).length).toBe(1);
    expect((await mails("approver", "change.edited.afterCab")).length).toBe(1);
    expect((await mails("owner", "change.edited.afterCab")).length).toBe(0);
    // Edits by the system are not "edits".
    await updateChange(c.id, { title: `${P}Edits, by the system` }, { id: null, name: "System", type: "system" });
    expect((await mails("manager", "change.edited.afterCab")).length).toBe(1);
  });

  it("tell the manager, owner, approver and CAB of a CAB vote, and the picked technicians when it closes", async () => {
    await setRule("change.approval.acted", { enabled: true });
    await setRule("change.closed.picked", { enabled: true, recipients: [people.picked.id] });
    const c = await newChange("Votes");
    await db.change.update({ where: { id: c.id }, data: { stage: "cab", cabStatus: "PENDING" } });
    const round = await db.cabRound.create({ data: { changeId: c.id, round: 1, cabName: `${P}CAB`, rule: "ALL", votes: { create: [{ approverId: people.cab.id }, { approverId: people.actor.id }] } }, include: { votes: true } });
    const vote = round.votes.find((v) => v.approverId === people.actor.id)!;
    await castVote(vote.id, "APPROVED", "Fine", actorOf(people.actor));
    for (const who of ["manager", "owner", "approver"]) expect((await mails(who, "change.approval.acted")).length, who).toBe(1);
    expect((await mails("actor", "change.approval.acted")).length).toBe(0);

    await db.change.update({ where: { id: c.id }, data: { stage: "close" } });
    const completed = await db.stageStatus.findFirstOrThrow({ where: { module: "CHANGE", systemKey: "close.completed" } });
    await setStatus(c.id, completed.id, null, actorOf(people.actor));
    expect((await mails("picked", "change.closed.picked")).length).toBe(1);
  });
});
