// Phase 249: the Resolution form's Request status on the desk's real statuses and life cycles: the
// statuses a template's life cycle allows from where the request is, the completed ones only for
// people who may close, and Resolved picked at first when it is allowed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { limitStatusChoices } from "@/lib/requests/life-cycle";
import { loadRequestOptions } from "@/lib/requests/options";
import { resolutionStatusChoices } from "@/lib/requests/resolution-status";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p249.int.test";
const P = "INTP249 ";
let techId = "";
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
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P249 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  techId = t.id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P249 Requester", userType: "REQUESTER" } });
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}monitor`, requesterId: requester.id }, { id: t.id, name: t.name, type: "user" })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the Resolution form's Request status", () => {
  it("offers the request's allowed statuses, completed ones to people who may close", async () => {
    const request = await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { statusId: true, templateId: true, technicianId: true } });
    const options = await loadRequestOptions();
    const allowed = await limitStatusChoices(db, options.status, request, techId);
    const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    const closer = resolutionStatusChoices(allowed, request.statusId, true);
    expect(request.statusId).toBe(open.id);
    expect(closer.options.find((o) => o.value === open.id)?.label).toBe("Open (as now)");
    expect(closer.defaultValue).toBe(resolved.id);
    const editor = resolutionStatusChoices(allowed, request.statusId, false);
    const completed = new Set(options.status.filter((s) => s.statusType === "COMPLETED").map((s) => s.value));
    expect(editor.options.some((o) => completed.has(o.value))).toBe(false);
    expect(editor.defaultValue).toBe(open.id);
  });
});
