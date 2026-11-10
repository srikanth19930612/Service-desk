// Phase 126: the portal's edit form brings the service's answers and new files to the update.
// Changed answers replace the stored ones, each one a history entry; files join the request.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p126.int.test";
const P = "INTP126 ";
let requester: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P126 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a requester's edit with answers and files", () => {
  it("replaces the answers, attaches the files and says so in the history", async () => {
    const template = await db.requestTemplate.create({ data: { name: `${P}Software`, kind: "SERVICE_REQUEST", questions: [{ id: "q1", label: "Software", type: "TEXT", required: true }, { id: "q2", label: "Licence", type: "YES_NO" }] } });
    const r = await createRequest({ kind: "SERVICE_REQUEST", templateId: template.id, subject: `${P}Editor`, requesterId: requester.id! }, requester, {
      source: "portal",
      answers: [{ id: "q1", label: "Software", value: "Editor 2" }, { id: "q2", label: "Licence", value: "No" }],
    });
    const file = { storageKey: `p126/${r.id}/quote.txt`, fileName: "quote.txt", mimeType: "text/plain", size: 12 };
    await updateRequest(r.id, {}, requester, { reason: "Edited by the requester", audience: "portal", answers: [{ id: "q1", label: "Software", value: "Editor 3" }, { id: "q2", label: "Licence", value: "No" }], files: [file] });
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { attachments: true } });
    expect(after.answers).toEqual([{ id: "q1", label: "Software", value: "Editor 3" }, { id: "q2", label: "Licence", value: "No" }]);
    expect(after.attachments.map((a) => a.fileName)).toEqual(["quote.txt"]);
    const log = await db.auditLog.findFirst({ where: { entityId: r.id, action: "request.updated" }, orderBy: { createdAt: "desc" } });
    const changes = ((log?.changes as { changes?: { label: string; from: string | null; to: string | null }[] } | null)?.changes ?? []).map((c) => [c.label, c.from, c.to]);
    expect(changes).toContainEqual(["Software", "Editor 2", "Editor 3"]);
    expect(changes).toContainEqual(["Attachments", null, "quote.txt"]);
    expect(changes.some(([label]) => label === "Licence")).toBe(false);
    // Nothing changed: no entry at all.
    const before = await db.auditLog.count({ where: { entityId: r.id } });
    await updateRequest(r.id, {}, requester, { reason: "Edited by the requester", audience: "portal", answers: after.answers as { id: string; label: string; value: string }[] });
    expect(await db.auditLog.count({ where: { entityId: r.id } })).toBe(before);
  });
});
