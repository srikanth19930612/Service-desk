// Phase 48: the reference's release notification rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { linkReleaseProblem, unlinkReleaseProblem } from "@/lib/record-links";
import { advanceRelease, approveReleaseStage, createRelease, linkChange, unlinkChange, updateRelease, type ReleaseActor } from "@/lib/releases/service";
import { linkRelease, unlinkRelease } from "@/lib/requests/associations";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p48.int.test";
const P = "INTP48 ";
const EVENTS = [
  "release.assigned.requester",
  "release.assigned.engineer",
  "release.assigned.manager",
  "release.role.assigned",
  "release.role.removed",
  "release.approval.acted",
  "release.request.linked",
  "release.request.unlinked",
  "release.problem.linked",
  "release.problem.unlinked",
  "release.change.linked",
  "release.change.unlinked",
  "release.deployment.started",
  "release.deployment.completed",
  "release.edited.picked",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

const actorOf = (p: Person): ReleaseActor => ({ id: p.id, name: p.name, type: "user" });
const setRule = (event: string, recipients?: string[]) => {
  const data = { enabled: true, subject: `{{release.ref}} ${event}`, body: "{{actor.name}} {{link.what}} {{release.roles}}", ...(recipients ? { recipients } : {}) };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` } } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes, ...problems, ...reqs].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { toAddresses: { hasSome: Object.values(people).map((p) => p.email) } }] } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const name of ["actor", "manager", "engineer", "qa", "reviewer", "tech", "changeowner", "requester", "outsider"]) people[name] = { id: "", name: `P48 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRelease = (title: string, extra: object = {}) =>
  createRelease({ title: `${P}${title}`, managerId: people.manager.id, engineerId: people.engineer.id, qaManagerId: people.qa.id, ...extra }, actorOf(people.actor));

describe("release notification rules", () => {
  it("tell people given and taken out of release roles, never the actor", async () => {
    const r = await newRelease("Roles", { requesterId: people.requester.id, reviewerId: people.actor.id });
    expect(await count("manager", "release.assigned.manager")).toBe(1);
    expect(await count("engineer", "release.assigned.engineer")).toBe(1);
    expect(await count("requester", "release.assigned.requester")).toBe(1);
    expect(await count("qa", "release.role.assigned")).toBe(1);
    expect(await count("actor", "release.role.assigned")).toBe(0);
    await updateRelease(r.id, { qaManagerId: people.reviewer.id, engineerId: people.engineer.id }, actorOf(people.actor));
    expect(await count("qa", "release.role.removed")).toBe(1);
    expect(await count("reviewer", "release.role.assigned")).toBe(1);
    // An unchanged engineer is not told again.
    expect(await count("engineer", "release.assigned.engineer")).toBe(1);
  });

  it("tell the engineer and the record's own person when records are linked and detached", async () => {
    const r = await newRelease("Links");
    const actor = { id: people.actor.id, name: people.actor.name, type: "user" as const };
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Patch`, workflowId: standard, ownerId: people.changeowner.id }, actor, { canChooseWorkflow: true });
    await linkChange(r.id, change.id, actorOf(people.actor));
    await unlinkChange(r.id, change.id, actorOf(people.actor));
    const p = await createProblem({ title: `${P}Crash`, technicianId: people.tech.id }, actor);
    await linkReleaseProblem(r.id, p.id, "CAUSED", actorOf(people.actor));
    await unlinkReleaseProblem(r.id, p.id, actorOf(people.actor));
    const req = await createRequest({ kind: "INCIDENT", subject: `${P}Slow`, requesterId: people.requester.id, technicianId: people.tech.id }, actor, { source: "console" });
    await linkRelease(req.id, r.number, actor);
    await unlinkRelease(req.id, r.id, actor);
    for (const [who, event] of [
      ["engineer", "release.change.linked"],
      ["changeowner", "release.change.linked"],
      ["changeowner", "release.change.unlinked"],
      ["tech", "release.problem.linked"],
      ["tech", "release.problem.unlinked"],
      ["tech", "release.request.linked"],
      ["engineer", "release.request.unlinked"],
    ]) {
      expect(await count(who, event), `${who} ${event}`).toBe(1);
    }
  });

  it("tell the engineer and change owners as deployment starts and completes, and managers of sign-offs", async () => {
    const r = await newRelease("Deploy");
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Rollout`, workflowId: standard, ownerId: people.changeowner.id }, { id: people.actor.id, name: people.actor.name, type: "user" }, { canChooseWorkflow: true });
    await linkChange(r.id, change.id, actorOf(people.actor));
    await db.release.update({ where: { id: r.id }, data: { stage: "testing" } });
    // The QA manager signs off Testing: the manager and engineer hear of it.
    await approveReleaseStage(r.id, "Tests pass", actorOf(people.qa));
    expect(await count("manager", "release.approval.acted")).toBe(1);
    expect(await count("engineer", "release.approval.acted")).toBe(1);
    await db.release.update({ where: { id: r.id }, data: { stage: "uat" } });
    await advanceRelease(r.id, null, actorOf(people.actor));
    expect(await count("engineer", "release.deployment.started")).toBe(1);
    expect(await count("changeowner", "release.deployment.started")).toBe(1);
    await advanceRelease(r.id, null, actorOf(people.actor));
    expect(await count("changeowner", "release.deployment.completed")).toBe(1);
  });

  it("tell the picked roles of edits by people", async () => {
    await setRule("release.edited.picked", ["manager", "no-such-role"]);
    const r = await newRelease("Edits");
    await updateRelease(r.id, { title: `${P}Edits, renamed` }, actorOf(people.actor));
    expect(await count("manager", "release.edited.picked")).toBe(1);
    expect(await count("engineer", "release.edited.picked")).toBe(0);
    await updateRelease(r.id, { title: `${P}Edits, by the system` }, { id: null, name: "System", type: "system" });
    expect(await count("manager", "release.edited.picked")).toBe(1);
  });
});
