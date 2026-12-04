// Phase 339: requester portal quick wins. A requester asked to approve a request can open it (read
// only) from their Approvals page; a manager allowed to see their direct reports' requests gets
// them as a view; the knowledge base is browsed by topic and its most read articles lead the home
// page; the portal's top bar carries its own title or the instance name.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { approverOfWhere, portalRequestWhere, portalVisibleWhere, readReason, reporteeOnlyWhere } from "@/lib/portal";
import { createRequest } from "@/lib/requests/service";
import { SETTINGS } from "@/lib/settings";
import { countByTopic, searchSolutions, type SearchOptions } from "@/lib/solutions/service";

const MARK = "@p339.int.test";
const P = "INTP339 ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let requester: Who;
let approver: Who;
let delegate: Who;
let stranger: Who;
let manager: Who;
let authorId = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const sids = (await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...sids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.solution.deleteMany({ where: { id: { in: sids } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { reportingToId: null } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string, name: string, extra: object = {}) => by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "REQUESTER", ...extra } }));
  manager = await make("manager", "P339 Manager");
  requester = await make("req", "P339 Requester", { reportingToId: manager.id });
  approver = await make("approver", "P339 Approver");
  delegate = await make("delegate", "P339 Delegate");
  stranger = await make("stranger", "P339 Stranger");
  authorId = (await db.user.create({ data: { email: `author${MARK}`, name: "P339 Author", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const raise = async (subject: string) => (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, description: "Laptop", requesterId: requester.id }, requester, { source: "portal" })).id;
const readable = async (userId: string, id: string) => Boolean(await db.request.findFirst({ where: { AND: [await portalVisibleWhere(userId), { id }] }, select: { id: true } }));
const own = async (userId: string, id: string) => Boolean(await db.request.findFirst({ where: { AND: [portalRequestWhere(userId), { id }] }, select: { id: true } }));

describe("an approver opens the request they are asked to approve", () => {
  it("lets the approver and the person handed the approval read it, not act on it, and nobody else", async () => {
    const id = await raise("needs approval");
    expect(await readable(approver.id, id)).toBe(false);
    await db.approvalStage.create({ data: { requestId: id, stage: 1, isActive: true, approvals: { create: { approverId: approver.id, delegatedToId: delegate.id, delegatedAt: new Date() } } } });
    expect(await readable(approver.id, id)).toBe(true);
    expect(await readable(delegate.id, id)).toBe(true);
    expect(await readable(stranger.id, id)).toBe(false);
    // Replying, closing and cancelling go through the requester's own requests only.
    expect(await own(approver.id, id)).toBe(false);
    expect(await db.request.count({ where: { AND: [await approverOfWhere(approver.id), { id }] } })).toBe(1);
  });

  it("lets someone covering the approver through My account delegation read it, as their Approvals page lists it", async () => {
    const id = await raise("delegated approval");
    const approverB = await db.user.create({ data: { email: `approver-b${MARK}`, name: "P339 Approver B", userType: "REQUESTER" } });
    const cover = await db.user.create({ data: { email: `cover${MARK}`, name: "P339 Cover", userType: "REQUESTER" } });
    await db.approvalStage.create({ data: { requestId: id, stage: 1, isActive: true, approvals: { create: { approverId: approverB.id } } } });
    expect(await readable(cover.id, id)).toBe(false);
    const day = 24 * 3600 * 1000;
    await db.approvalDelegation.create({ data: { delegatorId: approverB.id, delegateId: cover.id, startsAt: new Date(Date.now() - day), endsAt: new Date(Date.now() + day) } });
    try {
      expect(await readable(cover.id, id)).toBe(true);
    } finally {
      await db.approvalDelegation.deleteMany({ where: { delegatorId: approverB.id } });
    }
    // Once the delegation ends, so does the cover's access.
    expect(await readable(cover.id, id)).toBe(false);
  });

  it("explains why someone else can read a request, the first reason that holds", () => {
    const base = { editorId: null, approver: false, sharedWith: [], reporteeOf: null };
    expect(readReason({ ...base, editorId: "u" }, "u")).toBe("editor");
    expect(readReason({ ...base, approver: true, sharedWith: ["u"] }, "u")).toBe("approver");
    expect(readReason({ ...base, sharedWith: ["u"] }, "u")).toBe("shared");
    expect(readReason({ ...base, reporteeOf: "u" }, "u")).toBe("reportee");
    expect(readReason(base, "u")).toBe("department");
  });
});

describe("a manager's view of their team's requests", () => {
  it("is there only while the manager may see their direct reports' requests", async () => {
    const id = await raise("team request");
    expect(await reporteeOnlyWhere(manager.id)).toBeNull();
    expect(await readable(manager.id, id)).toBe(false);
    await db.user.update({ where: { id: manager.id }, data: { seesReporteeRequests: true } });
    const team = await reporteeOnlyWhere(manager.id);
    expect(team).not.toBeNull();
    const listed = await db.request.findMany({ where: { AND: [team!, { subject: { startsWith: P } }] }, select: { id: true } });
    expect(listed.map((r) => r.id)).toContain(id);
    expect(await readable(manager.id, id)).toBe(true);
    // Someone with no direct reports gets no view, even with the permission.
    await db.user.update({ where: { id: stranger.id }, data: { seesReporteeRequests: true } });
    expect(await reporteeOnlyWhere(stranger.id)).toBeNull();
  });
});

describe("the portal knowledge base by topic, and its most read articles", () => {
  async function solution(title: string, topicId: string | null, views: number, extra: object = {}) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    return db.solution.create({ data: { number: Number(nextval), title: `${P}${title}`, content: "Restart the spooler.", authorId, status: "APPROVED", isPublic: true, topicId, views, ...extra } });
  }

  it("counts what a requester can read per topic, finds a topic's articles and the loose ones, and orders by reads", async () => {
    const parent = await db.solutionTopic.create({ data: { name: `${P}Printing` } });
    const child = await db.solutionTopic.create({ data: { name: `${P}Toner`, parentId: parent.id } });
    await solution("Paper jam", parent.id, 5);
    await solution("Toner low", child.id, 50);
    await solution("Draft", child.id, 99, { status: "DRAFT" });
    await solution("Internal", child.id, 99, { isPublic: false });
    const loose = await solution("No topic", null, 1);
    const visible: SearchOptions = { publicOnly: true, viewerGroupIds: [] };

    const counts = await countByTopic(visible);
    expect(counts.get(parent.id)).toBe(1);
    expect(counts.get(child.id)).toBe(1);

    const both = await searchSolutions({ ...visible, topicIds: [parent.id, child.id], order: "popular" });
    expect(both.hits.map((h) => h.title)).toEqual([`${P}Toner low`, `${P}Paper jam`]);
    const none = await searchSolutions({ ...visible, noTopic: true, limit: 100 });
    expect(none.hits.every((h) => h.topicId === null)).toBe(true);
    expect(none.hits.map((h) => h.id)).toContain(loose.id);
  });
});

describe("the portal's title", () => {
  it("is blank unless set, so the top bar shows the instance name", () => {
    expect(SETTINGS.portal.parse({}).title).toBe("");
    expect(SETTINGS.portal.parse({ title: "  Help Center " }).title).toBe("Help Center");
    expect(SETTINGS.portal.safeParse({ title: "x".repeat(81) }).success).toBe(false);
  });
});
