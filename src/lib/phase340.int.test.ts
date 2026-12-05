// Phase 340: a requester's own custom views of their requests in the portal. The conditions only
// use what a requester sees on a request; a view never shows a request the person could not
// already open; views are private; a hand-made address cannot reach console columns.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { CustomViewError } from "@/lib/custom-views";
import { deletePortalView, listPortalViews, PORTAL_REQUESTS, portalViewFields, portalViewState, savePortalView } from "@/lib/portal-views";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p340.int.test";
const P = "INTP340 ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let alice: Who;
let bob: Who;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.savedView.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string, name: string) => by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "REQUESTER" } }));
  alice = await make("alice", "P340 Alice");
  bob = await make("bob", "P340 Bob");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const raise = async (who: Who, subject: string) => (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, description: "Laptop", requesterId: who.id }, who, { source: "portal" })).id;
const cv = (conditions: object[], match = "all") => JSON.stringify({ match, conditions });
async function listed(userId: string, sp: Record<string, string>) {
  const s = await portalViewState(userId, sp);
  const ids = s.where ? (await db.request.findMany({ where: { AND: [s.where, { subject: { startsWith: P } }] }, select: { id: true } })).map((r) => r.id) : [];
  return { s, ids };
}

describe("what a requester's view can test", () => {
  it("offers only what the requester sees, with statuses in the portal's words", async () => {
    const { fields, catalogue } = await portalViewFields(alice.id);
    expect(fields.map((f) => f.key)).toEqual(["subject", "description", "kind", "state", "status", "templateId", "technician", "requester", "createdAt", "lastActivityAt"]);
    // No console columns: groups, sites, priorities, categories.
    for (const key of ["groupId", "siteId", "priorityId", "categoryId"]) expect(Object.hasOwn(catalogue, key)).toBe(false);
    const status = fields.find((f) => f.key === "status")!;
    const labels = status.options!.map((o) => o.label);
    // Every status that stops the clock reads "Waiting"; it is offered once.
    if ((await db.status.count({ where: { stopTimer: true, statusType: "IN_PROGRESS" } })) > 0) expect(labels.filter((l) => l === "Waiting")).toHaveLength(1);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("a requester's custom view", () => {
  it("narrows what the person may read and never shows anyone else's request", async () => {
    const mine = await raise(alice, "printer jam");
    const theirs = await raise(bob, "printer jam too");
    const view = await savePortalView({ userId: alice.id, name: "Printer", criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }] } });
    const { ids } = await listed(alice.id, { saved: view.id });
    expect(ids).toContain(mine);
    expect(ids).not.toContain(theirs);
    // The same conditions applied from the address, unsaved, keep to the same bounds.
    const applied = await listed(alice.id, { cv: cv([{ field: "subject", operator: "contains", value: "printer" }]) });
    expect(applied.ids).toEqual(expect.arrayContaining([mine]));
    expect(applied.ids).not.toContain(theirs);
  });

  it("leaves out conditions on console columns written into the address by hand", async () => {
    const mine = await raise(alice, "group probe");
    const { s, ids } = await listed(alice.id, { cv: cv([{ field: "subject", operator: "contains", value: "group probe" }, { field: "groupId", operator: "isEmpty" }]) });
    expect(s.dropped).toBe(1);
    expect(s.criteria?.conditions.map((c) => c.field)).toEqual(["subject"]);
    expect(ids).toEqual([mine]);
  });

  it("matches the portal's status wording, open or closed", async () => {
    const id = await raise(alice, "status probe");
    const { ids: open } = await listed(alice.id, { cv: cv([{ field: "subject", operator: "contains", value: "status probe" }, { field: "state", operator: "is", value: "open" }]) });
    expect(open).toEqual([id]);
    const { ids: closed } = await listed(alice.id, { cv: cv([{ field: "subject", operator: "contains", value: "status probe" }, { field: "state", operator: "is", value: "closed" }]) });
    expect(closed).toEqual([]);
    const waiting = await db.status.findFirst({ where: { stopTimer: true, statusType: "IN_PROGRESS" } });
    if (waiting) {
      await db.request.update({ where: { id }, data: { statusId: waiting.id } });
      const { ids } = await listed(alice.id, { cv: cv([{ field: "subject", operator: "contains", value: "status probe" }, { field: "status", operator: "is", value: "Waiting" }]) });
      expect(ids).toEqual([id]);
    }
  });

  it("is private: nobody else lists, opens, changes or deletes it", async () => {
    const view = await savePortalView({ userId: alice.id, name: "Mine only", criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "x" }] } });
    expect((await db.savedView.findUniqueOrThrow({ where: { id: view.id } })).isPublic).toBe(false);
    expect(await listPortalViews(bob.id)).toEqual([]);
    const opened = await portalViewState(bob.id, { saved: view.id });
    expect(opened.missing).toBe(true);
    expect(opened.where).toBeNull();
    await expect(savePortalView({ userId: bob.id, id: view.id, name: "Taken", criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "y" }] } })).rejects.toThrow(CustomViewError);
    expect(await deletePortalView(bob.id, view.id)).toBe(false);
    // A public console view of someone else never shows up among the portal's.
    await db.savedView.create({ data: { userId: bob.id, module: "changes", name: "Bob's public", params: "", isPublic: true } });
    expect((await listPortalViews(alice.id)).map((v) => v.name)).not.toContain("Bob's public");
    expect(await deletePortalView(alice.id, view.id)).toBe(true);
  });

  it("needs a name of its own and at least one condition", async () => {
    const criteria = { match: "all" as const, conditions: [{ field: "subject", operator: "contains" as const, value: "z" }] };
    await savePortalView({ userId: alice.id, name: "Twice", criteria });
    await expect(savePortalView({ userId: alice.id, name: "twice", criteria })).rejects.toThrow("You already have a view of that name.");
    await expect(savePortalView({ userId: alice.id, name: "  ", criteria })).rejects.toThrow("Name the view.");
    await expect(savePortalView({ userId: alice.id, name: "Empty", criteria: { match: "all", conditions: [] } })).rejects.toThrow("Add at least one condition.");
    // Bob may use the same name: names are per person.
    await savePortalView({ userId: bob.id, name: "Twice", criteria });
    expect(await db.savedView.count({ where: { module: PORTAL_REQUESTS, name: "Twice" } })).toBe(2);
  });
});
