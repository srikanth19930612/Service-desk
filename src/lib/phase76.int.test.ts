// Phase 76: Quick incident. The dialog and its action are covered end to end (e2e/phase76);
// here, the setting's default and what a quick incident carries when raised.
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";
import { SETTINGS } from "@/lib/settings";

const MARK = "@p76.int.test";
let requesterId = "";
let tech: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P76 Requester" } })).id;
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P76 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

it("is off until an admin turns it on, as in the reference", () => {
  expect(SETTINGS.requests.parse({}).quickIncident).toBe(false);
});

it("raises an incident from the four quick fields with the default incident template", async () => {
  const template = await db.requestTemplate.findFirst({ where: { isActive: true, kind: "INCIDENT" }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  const site = await db.site.findFirst({ where: { isActive: true } });
  const r = await createRequest(
    { kind: "INCIDENT", templateId: template?.id ?? null, requesterId, siteId: site?.id ?? null, subject: "P76 Printer jam", description: "Tray 2" },
    tech,
    { source: "console" },
  );
  expect(r).toMatchObject({ kind: "INCIDENT", subject: "P76 Printer jam", description: "Tray 2", requesterId, siteId: site?.id ?? null, templateId: template?.id ?? null });
});
