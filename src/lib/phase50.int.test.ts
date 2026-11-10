// Phase 50: the reference's solution notification rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { addSolutionComment, editSolutionComment } from "@/lib/solutions/comments";
import { sendSolutionDateNotices } from "@/lib/solutions/notices";
import { createSolution, decideSolution, updateSolution } from "@/lib/solutions/service";

const MARK = "@p50.int.test";
const P = "INTP50 ";
const EVENTS = [
  "solution.approved.technicians",
  "solution.changed.picked",
  "solution.comment.picked",
  "solution.comment.author",
  "solution.review.soon",
  "solution.expiry.soon",
  "solution.review.reached",
  "solution.expired",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown; leadDays: number | null }[] = [];
let original: Awaited<ReturnType<typeof getSetting<"solutions">>>;
let groupId = "";
let topicId = "";

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const asUser = (p: Person, grants: CurrentUser["grants"] = [{ module: "solutions", action: "view", scope: "ALL" }]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [groupId], grants });
const setRule = (event: string, extra: { enabled?: boolean; recipients?: string[]; leadDays?: number | null } = {}) => {
  const data = { enabled: true, subject: `{{solution.ref}} ${event}`, body: "{{actor.name}} {{comment.body}} {{topic.name}}", ...extra };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` } } });
/** Mails about one solution (other solutions here have default review dates too). */
const countFor = (solutionId: string, who: string, event: string) =>
  db.emailMessage.count({ where: { entityId: solutionId, toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` } } });
const DAY = 24 * 60 * 60 * 1000;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const sols = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: sols.map((s) => s.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: sols.map((s) => s.id) } }, { toAddresses: { hasSome: Object.values(people).map((p) => p.email) } }] } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients, leadDays: r.leadDays }));
  original = await getSetting("solutions");
  for (const name of ["author", "writer", "approver", "picked", "outsider", "owner"]) people[name] = { id: "", name: `P50 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  const [tech, admin] = await Promise.all([db.role.findUniqueOrThrow({ where: { name: "Technician" } }), db.role.findUniqueOrThrow({ where: { name: "Administrator" } })]);
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Writers` } })).id;
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN", roles: { create: { roleId: key === "approver" ? admin.id : tech.id } } } })).id;
    // Everyone but the outsider is in the group the solutions are shared with.
    if (key !== "outsider") await db.technicianGroupMember.create({ data: { groupId, userId: p.id } });
  }
  topicId = (await db.solutionTopic.create({ data: { name: `${P}Network`, ownerId: people.owner.id } })).id;
  await saveSetting("solutions", { ...original, requireApproval: true, approveOwn: false, requesterComments: true });
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await saveSetting("solutions", original);
  await cleanup();
  await db.$disconnect();
});

const newSolution = (title: string, extra: object = {}, submit = false) =>
  createSolution({ title: `${P}${title}`, content: "Steps.", isPublic: false, topicId, ...extra }, actorOf(people.author), { submit, sharedGroupIds: [groupId] });

describe("solution rules", () => {
  it("tell the picked technicians of new and edited solutions, only if they may open them", async () => {
    await setRule("solution.changed.picked", { recipients: [people.picked.id, people.outsider.id, people.author.id] });
    const s = await newSolution("Picked");
    await updateSolution(s.id, { title: `${P}Picked, edited`, content: "More steps.", isPublic: false, topicId }, actorOf(people.writer), { sharedGroupIds: [groupId] });
    expect(await count("picked", "solution.changed.picked")).toBe(2);
    expect(await count("outsider", "solution.changed.picked")).toBe(0);
    // The author made the first change: told only of the writer's edit.
    expect(await count("author", "solution.changed.picked")).toBe(1);
  });

  it("tell the other writers when an approver approves, not the author", async () => {
    const s = await newSolution("Approved", {}, true);
    await updateSolution(s.id, { title: s.title, content: "Writer's steps.", isPublic: false, topicId }, actorOf(people.writer), { submit: true, sharedGroupIds: [groupId] });
    await decideSolution(s.id, "APPROVED", null, actorOf(people.approver));
    expect(await count("writer", "solution.approved.technicians")).toBe(1);
    expect(await count("author", "solution.approved.technicians")).toBe(0);
  });

  it("tell picked technicians of comments added or edited, and the author of new ones", async () => {
    await setRule("solution.comment.picked", { recipients: [people.picked.id] });
    const s = await newSolution("Commented", {}, true);
    await decideSolution(s.id, "APPROVED", null, actorOf(people.approver));
    const c = await addSolutionComment(s.id, asUser(people.writer), "console", { body: "Check the cable first.", showToRequester: false });
    await editSolutionComment(c.id, asUser(people.writer), "console", { body: "Check both cables first.", showToRequester: false });
    expect(await count("picked", "solution.comment.picked")).toBe(2);
    expect(await count("author", "solution.comment.author")).toBe(1);
  });
});

describe("review and expiry notices", () => {
  it("come once per date, to the picked technicians and the topic owner, and again for a new date", async () => {
    await setRule("solution.review.soon", { recipients: [people.picked.id], leadDays: 3 });
    await setRule("solution.expiry.soon", { recipients: [people.picked.id], leadDays: 0 });
    const now = new Date("2030-01-10T12:00:00Z");
    const s = await newSolution("Dated", { reviewAt: "2030-01-12", expiresAt: "2030-01-11" }, true);
    await decideSolution(s.id, "APPROVED", null, actorOf(people.approver));
    const before = (await db.solution.findUniqueOrThrow({ where: { id: s.id } })).updatedAt;
    await sendSolutionDateNotices(now);
    expect(await countFor(s.id, "picked", "solution.review.soon")).toBe(1);
    expect(await countFor(s.id, "owner", "solution.review.soon")).toBe(1);
    // Lead time 0: no "about to expire" notice.
    expect(await countFor(s.id, "owner", "solution.expiry.soon")).toBe(0);
    // Stamping does not change the solution's "updated" time.
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).updatedAt).toEqual(before);
    await sendSolutionDateNotices(now);
    expect(await countFor(s.id, "owner", "solution.review.soon")).toBe(1);
    // A new review date sends it again.
    await db.solution.update({ where: { id: s.id }, data: { reviewAt: new Date("2030-01-13T00:00:00Z") } });
    await sendSolutionDateNotices(now);
    expect(await countFor(s.id, "owner", "solution.review.soon")).toBe(2);
    // Reached.
    await sendSolutionDateNotices(new Date(now.getTime() + 5 * DAY));
    expect(await countFor(s.id, "owner", "solution.review.reached")).toBe(1);
    expect(await countFor(s.id, "owner", "solution.expired")).toBe(1);
  });

  it("do not send old news when a rule is switched on later", async () => {
    await setRule("solution.expired", { enabled: false });
    const now = new Date("2030-03-10T12:00:00Z");
    const s = await newSolution("Old", { expiresAt: "2030-03-01" }, true);
    await decideSolution(s.id, "APPROVED", null, actorOf(people.approver));
    await sendSolutionDateNotices(now);
    await setRule("solution.expired", { enabled: true });
    await sendSolutionDateNotices(new Date(now.getTime() + DAY));
    const mails = await db.emailMessage.count({ where: { entityId: s.id, subject: { endsWith: " solution.expired" } } });
    expect(mails).toBe(0);
    // Drafts get no notices at all.
    const draft = await newSolution("Draft", { reviewAt: "2030-03-01" });
    await sendSolutionDateNotices(now);
    expect(await db.emailMessage.count({ where: { entityId: draft.id, subject: { contains: "solution.review" } } })).toBe(0);
  });
});
