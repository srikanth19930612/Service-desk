// Phase 74: business rules on delete, the abort action, and custom actions from rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { trashRequests } from "@/lib/requests/service-extras";
import { createRequest, RequestError, SYSTEM_ACTOR, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p74.int.test";
const P = "INTP74 ";
let tech: Actor;
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const rule = (name: string, when: { onCreate?: boolean; onUpdate?: boolean; onDelete?: boolean }, word: string, actions: object[], over: object = {}) =>
  db.businessRule.create({
    data: {
      name: `${P}${name}`,
      onCreate: false,
      ...when,
      cascade: true,
      sortOrder: -100,
      criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: word }] },
      actions: actions as object[],
      ...over,
    },
  });
const newRequest = (subject: string, actor: Actor = tech) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId }, actor, { source: "console" });

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P74 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P74 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("abort", () => {
  it("refuses a person's new request with the rule's message, but never stops the system", async () => {
    await rule("No laptops", { onCreate: true }, "zzlaptop", [{ type: "abort", message: "Laptop requests go through the catalog." }]);
    await expect(newRequest("zzlaptop broken")).rejects.toThrow("Laptop requests go through the catalog.");
    expect(await db.request.count({ where: { subject: `${P}zzlaptop broken` } })).toBe(0);
    const bySystem = await newRequest("zzlaptop from a schedule", SYSTEM_ACTOR);
    expect(bySystem.id).toBeTruthy();
  });

  it("refuses an edit and leaves the request as it was", async () => {
    await rule("Frozen", { onUpdate: true }, "zzfrozen", [{ type: "abort", message: "Frozen requests cannot change." }]);
    const r = await newRequest("plain one");
    await expect(updateRequest(r.id, { subject: `${P}zzfrozen now` }, tech)).rejects.toThrow(RequestError);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).subject).toBe(`${P}plain one`);
  });
});

describe("rules on delete", () => {
  it("keep a request a rule refuses, trash the others, mail and run custom actions for those deleted", async () => {
    const note = await db.customAction.create({ data: { name: `${P}tell requester`, kind: "NOTIFICATION", config: { to: ["requester"], subject: `${P}deleted {{request.ref}}`, body: "Removed." } } });
    await rule("Keep audits", { onDelete: true }, "zzaudit", [{ type: "abort", message: "Audit requests are kept." }]);
    await rule("Tell on delete", { onDelete: true }, "zzbye", [
      { type: "notify", to: ["requester"], subject: `${P}bye mail`, body: "Your request was removed." },
      { type: "custom", actionIds: [note.id] },
    ]);
    const keep = await newRequest("zzaudit log");
    const bye = await newRequest("zzbye old one");
    const { trashed, refused } = await trashRequests([keep.id, bye.id], tech);
    expect(trashed).toEqual([bye.id]);
    expect(refused).toEqual([{ id: keep.id, number: keep.number, message: "Audit requests are kept." }]);
    expect((await db.request.findUniqueOrThrow({ where: { id: keep.id } })).isDeleted).toBe(false);
    expect((await db.request.findUniqueOrThrow({ where: { id: bye.id } })).isDeleted).toBe(true);
    expect(await db.emailMessage.count({ where: { entityId: bye.id, subject: `${P}bye mail` } })).toBe(1);
    expect(await db.emailMessage.count({ where: { entityId: bye.id, subject: { startsWith: `${P}deleted` } } })).toBe(1);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: bye.id, action: "request.trashed" } });
    expect(JSON.stringify(log.changes)).toContain(`${P}Tell on delete`);
  });

  it("do not set fields on a request being deleted, and run only when switched on for delete", async () => {
    const high = await db.priority.findFirstOrThrow({ where: { isActive: true } });
    await rule("Set on delete", { onDelete: true }, "zzset", [{ type: "set", field: "priorityId", value: high.id }], { overrideExisting: true });
    await rule("Create only", { onCreate: true }, "zzcreateonly", [{ type: "abort", message: "never on delete" }]);
    const r = await newRequest("zzset me");
    const before = (await db.request.findUniqueOrThrow({ where: { id: r.id } })).priorityId;
    await trashRequests([r.id], tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).priorityId).toBe(before);
    const other = await newRequest("zzcreateonly is fine", SYSTEM_ACTOR);
    expect((await trashRequests([other.id], tech)).refused).toEqual([]);
  });
});

describe("custom actions from rules", () => {
  it("run once the request is saved", async () => {
    const note = await db.customAction.create({ data: { name: `${P}welcome`, kind: "NOTIFICATION", config: { to: ["requester"], subject: `${P}welcome {{request.ref}}`, body: "Hello." } } });
    await rule("Welcome", { onCreate: true }, "zzwelcome", [{ type: "custom", actionIds: [note.id] }]);
    const r = await newRequest("zzwelcome aboard");
    expect(await db.emailMessage.count({ where: { entityId: r.id, subject: { startsWith: `${P}welcome` } } })).toBe(1);
  });
});
