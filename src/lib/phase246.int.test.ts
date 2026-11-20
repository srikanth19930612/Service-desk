// Phase 246: Global variables on the real database: a group's values are kept sealed when the server
// has a settings key, a webhook queued for a request is filled with them (and keeps a header's key
// sealed in its call log), and a webhook naming a missing or unreadable variable is refused, logged
// with the reason, rather than sent with an empty key.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { loadGlobalValues, saveGlobalGroup } from "@/lib/automation/global-variables-data";
import { queueWebhook } from "@/lib/automation/webhooks";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p246.int.test";
const P = "INTP246 ";
const GROUP = "P246Vendor";
const KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
let requestId = "";
let actionId = "";
let savedKey: string | undefined;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.webhookCall.deleteMany({ where: { requestId: { in: rids } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.globalVariableGroup.deleteMany({ where: { name: { startsWith: "P246" } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  // A settings key for this file, so values are sealed; the one set before is put back after.
  savedKey = process.env.SETTINGS_SECRET_KEY;
  process.env.SETTINGS_SECRET_KEY = KEY;
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P246 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P246 Requester", userType: "REQUESTER" } });
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}vendor`, requesterId: requester.id }, { id: t.id, name: t.name, type: "user" })).id;
  actionId = (await db.customAction.create({ data: { name: `${P}hook`, kind: "WEBHOOK", config: {} } })).id;
});

afterAll(async () => {
  await cleanup();
  if (savedKey === undefined) delete process.env.SETTINGS_SECRET_KEY;
  else process.env.SETTINGS_SECRET_KEY = savedKey;
  await db.$disconnect();
});

const config = (over: Record<string, unknown> = {}) => ({
  url: "https://hooks.example.invalid/{{global.P246Vendor.region}}/tickets",
  method: "POST" as const,
  headers: [{ name: "Authorization", value: "Bearer {{global.P246Vendor.api_key}}" }],
  params: [{ name: "ref", value: "{{request.ref}}" }],
  ...over,
});

describe("global variables", () => {
  it("keeps the values sealed, and opens them for a webhook", async () => {
    await saveGlobalGroup(null, { name: GROUP, description: "Vendor desk", variables: [{ name: "api_key", value: "s3cret-key" }, { name: "region", value: "eu" }] });
    const row = await db.globalVariableGroup.findUniqueOrThrow({ where: { name: GROUP } });
    const stored = row.variables as { name: string; value: string }[];
    expect(stored.map((v) => v.name)).toEqual(["api_key", "region"]);
    for (const v of stored) expect(v.value.startsWith("v1:")).toBe(true);
    expect(JSON.stringify(row.variables)).not.toContain("s3cret-key");
    const { values, unreadable } = await loadGlobalValues();
    expect(values[`global.${GROUP}.api_key`]).toBe("s3cret-key");
    expect(unreadable).not.toContain(`global.${GROUP}.api_key`);
  });

  it("fills a queued webhook with them, the header's key sealed in the call log", async () => {
    const call = await queueWebhook({ id: actionId }, config(), requestId);
    expect(call?.error ?? null).toBeNull();
    expect(call?.url).toBe("https://hooks.example.invalid/eu/tickets");
    const auth = (call?.headers as Record<string, string>).Authorization;
    expect(auth.startsWith("v1:")).toBe(true);
    expect(JSON.stringify(call)).not.toContain("s3cret-key");
  });

  it("refuses a webhook naming a variable that does not exist", async () => {
    const call = await queueWebhook({ id: actionId }, config({ headers: [{ name: "Authorization", value: "Bearer {{global.P246Vendor.missing}}" }] }), requestId);
    expect(call?.error).toBe("There is no global variable global.P246Vendor.missing.");
    expect(call?.attemptedAt).not.toBeNull();
  });

  it("refuses a webhook whose variable can no longer be opened", async () => {
    // A value sealed with another key.
    const row = await db.globalVariableGroup.findUniqueOrThrow({ where: { name: GROUP } });
    process.env.SETTINGS_SECRET_KEY = "f".repeat(64);
    try {
      const call = await queueWebhook({ id: actionId }, config(), requestId);
      expect(call?.error).toMatch(/^The global variable global\.P246Vendor\.(api_key|region) cannot be read/);
    } finally {
      process.env.SETTINGS_SECRET_KEY = KEY;
    }
    expect(row.name).toBe(GROUP);
  });
});
