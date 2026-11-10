// Phase 67: parent and child requests, one level, and the "child requests closed" rule.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { autoCompleteRequest } from "@/lib/requests/auto-complete";
import { linkChildren, unlinkChild } from "@/lib/requests/links";
import { mergeRequests } from "@/lib/requests/service-extras";
import { duplicateRequest } from "@/lib/requests/request-tools";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p67.int.test";
let requesterId = "";
let actor: Actor;
let rules: Awaited<ReturnType<typeof getSetting<"closureRules">>>;
let closure: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const parentOf = async (id: string) => (await db.requestLink.findUnique({ where: { fromId: id } }))?.toId ?? null;
const newRequest = (subject: string) => createRequest({ kind: "INCIDENT", subject: `P67 ${subject}`, requesterId }, actor, { source: "console" });

beforeAll(async () => {
  await cleanup();
  rules = await getSetting("closureRules");
  closure = await getSetting("requests");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P67 Requester" } })).id;
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P67 Tech", userType: "TECHNICIAN" } });
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await saveSetting("closureRules", rules);
  await cleanup();
  await db.$disconnect();
});

describe("parent and child requests", () => {
  it("link children under a parent, with history on both and the comment kept", async () => {
    const p = await newRequest("Onboarding");
    const a = await newRequest("Laptop");
    const b = await newRequest("Badge");
    const { linked } = await linkChildren(p.id, [a.id, b.id], "New starter", actor);
    expect(linked).toBe(2);
    expect(await parentOf(a.id)).toBe(p.id);
    expect((await db.requestLink.findUniqueOrThrow({ where: { fromId: b.id } })).comment).toBe("New starter");
    expect(await db.auditLog.count({ where: { entityId: p.id, action: "request.linked" } })).toBe(2);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: a.id, action: "request.linked" } });
    expect(JSON.stringify(log.changes)).toContain("New starter");
    // Linking again changes nothing.
    await linkChildren(p.id, [a.id], null, actor);
    expect(await db.auditLog.count({ where: { entityId: a.id, action: "request.linked" } })).toBe(1);
  });

  it("keep one level: under a child means under its parent, and a moved parent brings its children", async () => {
    const root = await newRequest("Root");
    const child = await newRequest("Child");
    await linkChildren(root.id, [child.id], null, actor);
    const late = await newRequest("Late");
    // Attach on the page refuses a child as the parent; the list's link goes to its parent.
    await expect(linkChildren(child.id, [late.id], null, actor, { strict: true })).rejects.toThrow(/Attach requests there/);
    const { parent } = await linkChildren(child.id, [late.id], null, actor);
    expect(parent.id).toBe(root.id);
    expect(await parentOf(late.id)).toBe(root.id);

    const older = await newRequest("Older");
    await linkChildren(older.id, [root.id], null, actor);
    expect(await parentOf(root.id)).toBe(older.id);
    expect(await parentOf(child.id)).toBe(older.id);
    expect(await parentOf(late.id)).toBe(older.id);
    expect(await db.requestLink.count({ where: { toId: root.id } })).toBe(0);
    // The children that came along say so in their history.
    const moved = await db.auditLog.findFirstOrThrow({ where: { entityId: late.id, action: "request.linked" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(moved.changes)).toContain(`was under ${closure.incidentPrefix}${root.number}`);

    // A child of another parent moves to the new one.
    const other = await newRequest("Other");
    await linkChildren(other.id, [child.id], null, actor);
    expect(await parentOf(child.id)).toBe(other.id);
  });

  it("refuse a request as its own parent, in the code and the database, and one parent per child", async () => {
    const r = await newRequest("Self");
    await expect(linkChildren(r.id, [r.id], null, actor)).rejects.toThrow(/Pick the requests/);
    await expect(db.requestLink.create({ data: { fromId: r.id, toId: r.id } })).rejects.toThrow();
    const p1 = await newRequest("P1");
    const p2 = await newRequest("P2");
    await db.requestLink.create({ data: { fromId: r.id, toId: p1.id } });
    await expect(db.requestLink.create({ data: { fromId: r.id, toId: p2.id } })).rejects.toThrow();
  });

  it("detach a child, telling both histories", async () => {
    const p = await newRequest("Parent to detach");
    const c = await newRequest("Child to detach");
    await linkChildren(p.id, [c.id], null, actor);
    await unlinkChild(c.id, actor);
    expect(await parentOf(c.id)).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: { in: [p.id, c.id] }, action: "request.unlinked" } })).toBe(2);
  });

  it("make a duplicate a child of the original, or of the original's parent", async () => {
    const p = await newRequest("Dup parent");
    const c = await newRequest("Dup child");
    await linkChildren(p.id, [c.id], null, actor);
    const copyOfParent = await duplicateRequest(p.id, actor);
    expect(await parentOf(copyOfParent.id)).toBe(p.id);
    const copyOfChild = await duplicateRequest(c.id, actor);
    expect(await parentOf(copyOfChild.id)).toBe(p.id);
  });
});

describe("closure rule: all child requests must be closed", () => {
  it("hold the parent back while a child is open, naming the child", async () => {
    await saveSetting("closureRules", { ...rules, request: { ...rules.request, childrenClosed: true, requiredFields: [], checklistsDone: false, confirmAcknowledgement: false, requireClosureComments: false } });
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    const p = await newRequest("Rollout");
    const c = await newRequest("Rollout part");
    await linkChildren(p.id, [c.id], null, actor);
    const ref = `${closure.incidentPrefix}${c.number}`;
    await expect(updateRequest(p.id, { statusId: resolved.id, resolution: "Done" }, actor)).rejects.toThrow(ref);
    await updateRequest(c.id, { statusId: resolved.id, resolution: "Done" }, actor);
    const done = await updateRequest(p.id, { statusId: resolved.id, resolution: "Done" }, actor);
    expect(done.statusId).toBe(resolved.id);
  });

  it("keep the parent open when its last task finishes while a child is open, and refuse merging it", async () => {
    await saveSetting("closureRules", { ...rules, request: { ...rules.request, childrenClosed: true, autoComplete: "RESOLVED", autoCompleteWhen: "TASKS", requiredFields: [], checklistsDone: false, confirmAcknowledgement: false, requireClosureComments: false } });
    const p = await newRequest("Auto parent");
    const c = await newRequest("Auto child");
    await linkChildren(p.id, [c.id], null, actor);
    await db.requestTask.create({ data: { requestId: p.id, title: "P67 last task", status: "COMPLETED" } });
    expect(await autoCompleteRequest(p.id)).toBe(false);
    const still = await db.request.findUniqueOrThrow({ where: { id: p.id }, include: { status: true } });
    expect(still.status.statusType).not.toBe("COMPLETED");
    const into = await newRequest("Merge target");
    await expect(mergeRequests(into.id, [p.id], actor)).rejects.toThrow(`${closure.incidentPrefix}${c.number}`);
  });

  it("leave parents alone when the rule is off", async () => {
    await saveSetting("closureRules", { ...rules, request: { ...rules.request, childrenClosed: false, requiredFields: [], checklistsDone: false, confirmAcknowledgement: false, requireClosureComments: false } });
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    const p = await newRequest("Free parent");
    const c = await newRequest("Free child");
    await linkChildren(p.id, [c.id], null, actor);
    const done = await updateRequest(p.id, { statusId: resolved.id, resolution: "Done" }, actor);
    expect(done.statusId).toBe(resolved.id);
  });
});
