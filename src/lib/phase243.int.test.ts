// Phase 243: a request's History on real entries: what an edit, a note and the request's creation
// recorded, read back as the History tab reads them, offered as filter choices, filtered by
// operation, field and period, and grouped by day.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { changesOf, filterHistory, historyChoices, historyDays, parseHistoryFilter } from "@/lib/requests/history-view";
import { addComment, createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p243.int.test";
const P = "INTP243 ";
const ZONE = "Asia/Kolkata";
let requestId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P243 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P243 Requester", userType: "REQUESTER" } });
  const actor = { id: t.id, name: t.name, type: "user" as const };
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}scanner`, requesterId: requester.id }, actor)).id;
  // The request was raised 45 days ago; it was renamed and given a note today.
  await db.auditLog.updateMany({ where: { entityType: "Request", entityId: requestId, action: "request.created" }, data: { createdAt: new Date(Date.now() - 45 * 86_400_000) } });
  await updateRequest(requestId, { subject: `${P}scanner on floor 2` }, actor);
  await addComment(requestId, { kind: "NOTE", body: "P243 vendor called" }, actor);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The request's history as the tab reads it, newest first. */
async function history() {
  const rows = await db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId }, orderBy: { createdAt: "desc" } });
  return rows.map((e) => ({ at: e.createdAt, action: e.action, changes: changesOf(e.changes) }));
}
const actions = (items: { action: string }[]) => items.map((i) => i.action);

describe("a request's History", () => {
  it("offers what this request's history holds", async () => {
    const items = await history();
    const choices = historyChoices(items, (a) => a);
    expect(choices.ops.map((o) => o.value)).toEqual(expect.arrayContaining(["request.created", "request.updated", "comment.note"]));
    expect(choices.fields).toContainEqual({ value: "subject", label: "Subject" });
    expect(choices.additional).toEqual([]);
  });

  it("keeps the entries of a chosen operation or field", async () => {
    const items = await history();
    const now = new Date();
    const subject = filterHistory(items, parseHistoryFilter({ hfield: "subject" }), now, ZONE);
    expect(actions(subject)).toEqual(["request.updated"]);
    expect(subject[0].changes).toContainEqual(expect.objectContaining({ field: "subject", to: `${P}scanner on floor 2` }));
    expect(actions(filterHistory(items, parseHistoryFilter({ hop: "comment.note" }), now, ZONE))).toEqual(["comment.note"]);
  });

  it("keeps the entries of the period", async () => {
    const items = await history();
    const now = new Date();
    expect(actions(filterHistory(items, parseHistoryFilter({ hrange: "today" }), now, ZONE))).not.toContain("request.created");
    expect(actions(filterHistory(items, parseHistoryFilter({ hrange: "last30" }), now, ZONE))).not.toContain("request.created");
    expect(actions(filterHistory(items, parseHistoryFilter({}), now, ZONE))).toContain("request.created");
  });

  it("groups the entries by day, today first and the request's creation last", async () => {
    const days = historyDays(await history(), ZONE);
    expect(days.length).toBeGreaterThanOrEqual(2);
    expect(actions(days[0].items)).toEqual(expect.arrayContaining(["request.updated", "comment.note"]));
    expect(actions(days.at(-1)!.items)).toEqual(["request.created"]);
  });
});
