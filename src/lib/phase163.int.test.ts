// Phase 163: syncing people from Microsoft Entra ID, against a stand-in for Microsoft's sign-in
// and Graph that serves users page by page, or one group's members. Covers adding, linking by
// user name, updating, turning off leavers (never administrators), the outcome kept for Setup,
// the daily switch, and Graph refusing the app.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { EntraUser } from "@/lib/auth/entra-plan";
import { dailyEntraSync, runEntraSync } from "@/lib/auth/entra-sync";
import { db } from "@/lib/db";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

const DOMAIN = "p163.int.test";
const TENANT = "0d0d0d0d-1111-2222-3333-444444444444";
const CLIENT = "c3c3c3c3-aaaa-bbbb-cccc-dddddddddddd";
const GROUP = "9a9a9a9a-1111-2222-3333-444444444444";
const KEY = Buffer.alloc(32, 5).toString("base64");
/** Managers, new departments and sites have their own tests (phase480.int.test.ts). */
const PHASE_480_OFF = { managers: false, createDepartments: false, sites: false };
const env = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL, graph: process.env.MICROSOFT_GRAPH_URL };
const started = new Date();

let server: Server;
let base = "";
/** The tenant's users as the stand-in serves them; the group holds the ids listed. */
let people: EntraUser[] = [];
let groupMembers: string[] = [];
let refuse = false;
const seen: { path: string; consistency: string | undefined }[] = [];
let before: { signIn: Awaited<ReturnType<typeof getSetting<"entraSignIn">>>; sync: Awaited<ReturnType<typeof getSetting<"entraSync">>>; state: Awaited<ReturnType<typeof getSetting<"entraSyncState">>> };

const oid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, over: Partial<EntraUser> = {}): EntraUser => ({ id: oid(n), displayName: `P163 Person ${n}`, userPrincipalName: `p${n}@${DOMAIN}`, accountEnabled: true, userType: "Member", jobTitle: null, mobilePhone: null, businessPhones: [], employeeId: null, department: null, ...over });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: `@${DOMAIN}` } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  // Only this test's sync entries: the shared database keeps everyone else's.
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }, { action: "entra.sync", createdAt: { gte: started } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.department.deleteMany({ where: { name: "P163 Finance" } });
}

beforeAll(async () => {
  await cleanup();
  before = { signIn: await getSetting("entraSignIn"), sync: await getSetting("entraSync"), state: await getSetting("entraSyncState") };
  await saveSetting("entraSyncState", { at: null, ok: false, error: null, missing: [], result: null });
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    seen.push({ path: url.pathname + url.search, consistency: req.headers["consistencylevel"] as string | undefined });
    const json = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === `/${TENANT}/oauth2/v2.0/token`) return json(200, { access_token: "p163-token", expires_in: 3600 });
    if (refuse) return json(403, { error: { code: "Authorization_RequestDenied", message: "Insufficient privileges to complete the operation." } });
    if (url.pathname === "/v1.0/users") {
      // Two pages: the first names the second by its own address.
      const page = Number(url.searchParams.get("page") ?? "0");
      const slice = people.slice(page * 2, page * 2 + 2);
      return json(200, { value: slice, ...(page * 2 + 2 < people.length ? { "@odata.nextLink": `${base}/v1.0/users?page=${page + 1}` } : {}) });
    }
    if (url.pathname === `/v1.0/groups/${GROUP}/transitiveMembers/microsoft.graph.user`) return json(200, { value: people.filter((p) => groupMembers.includes(p.id)) });
    json(404, { error: { code: "Request_ResourceNotFound", message: "Not found." } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { MICROSOFT_LOGIN_URL: base, MICROSOFT_GRAPH_URL: base, SETTINGS_SECRET_KEY: KEY });
  await saveSetting("entraSignIn", { enabled: false, tenant: TENANT, clientId: CLIENT, secret: sealSecret("p163-secret"), createUsers: false, passwordSignIn: "everyone" });
});

beforeEach(() => {
  forgetGraphTokens();
  refuse = false;
});

afterAll(async () => {
  await saveSetting("entraSignIn", before.signIn);
  await saveSetting("entraSync", before.sync);
  await saveSetting("entraSyncState", before.state);
  for (const [k, v] of [["SETTINGS_SECRET_KEY", env.key], ["MICROSOFT_LOGIN_URL", env.login], ["MICROSOFT_GRAPH_URL", env.graph]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  forgetGraphTokens();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await cleanup();
  await db.$disconnect();
});

describe("syncing the whole tenant", () => {
  it("adds people, links an existing account by user name, updates profiles and skips guests", async () => {
    const finance = await db.department.create({ data: { name: "P163 Finance" } });
    const existing = await db.user.create({ data: { email: `p1@${DOMAIN}`, name: "Old name", userType: "TECHNICIAN" } });
    people = [person(1, { displayName: "Ana Tech", jobTitle: "Engineer", department: "p163 finance" }), person(2, { businessPhones: ["+91 40 1"] }), person(3, { userType: "Guest" }), person(4, { accountEnabled: false })];
    await saveSetting("entraSync", { daily: false, groupId: "", createUsers: true, updateProfiles: true, turnOffLeavers: false, ...PHASE_480_OFF });
    // SEC-21: a technician links by user name only while passwords are kept for administrators.
    const signIn = await getSetting("entraSignIn");
    expect(await runEntraSync()).toMatchObject({ linked: 0, conflicts: 1 });
    expect((await db.user.findUniqueOrThrow({ where: { id: existing.id } })).entraOid).toBeNull();
    await saveSetting("entraSignIn", { ...signIn, passwordSignIn: "admins" });

    const r = await runEntraSync();
    expect(r).toMatchObject({ fetched: 4, created: 0, linked: 1, updated: 1, turnedOff: 0, skipped: 1 });
    // The technician is told; the requester the first run added is not (a first sync links many).
    expect(await db.emailMessage.count({ where: { entityType: "User", entityId: existing.id, subject: "Your account is linked to Microsoft" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: existing.id, action: "user.entra_linked" } })).toBe(1);
    // Both pages were read on each of the two runs, and the whole tenant needs no advanced query headers.
    expect(seen.filter((s) => s.path.startsWith("/v1.0/users")).length).toBe(4);
    const linked = await db.user.findUniqueOrThrow({ where: { id: existing.id } });
    expect([linked.entraOid, linked.name, linked.jobTitle, linked.departmentId, linked.userType]).toEqual([oid(1), "Ana Tech", "Engineer", finance.id, "TECHNICIAN"]);
    const added = await db.user.findUniqueOrThrow({ where: { email: `p2@${DOMAIN}` }, include: { roles: { include: { role: true } } } });
    expect([added.userType, added.entraOid, added.phone, added.passwordHash]).toEqual(["REQUESTER", oid(2), "+91 40 1", null]);
    expect(added.roles.map((x) => x.role.name)).toEqual(["Requester"]);
    // Neither the guest nor the disabled newcomer is added.
    expect(await db.user.count({ where: { email: { in: [`p3@${DOMAIN}`, `p4@${DOMAIN}`] } } })).toBe(0);
    const state = await getSetting("entraSyncState");
    expect([state.ok, state.result?.linked]).toEqual([true, 1]);
  });

  it("turns off leavers, keeps administrators on, and holds back a run that would turn off too many", async () => {
    // Six linked people; then 2 is disabled and 6 is deleted in Entra.
    people = [1, 2, 3, 4, 5, 6].map((n) => person(n));
    await saveSetting("entraSync", { daily: false, groupId: "", createUsers: true, updateProfiles: false, turnOffLeavers: false, ...PHASE_480_OFF });
    await runEntraSync();
    const admin = await db.user.findUniqueOrThrow({ where: { email: `p1@${DOMAIN}` } });
    await db.user.update({ where: { id: admin.id }, data: { roles: { create: { roleId: (await db.role.findUniqueOrThrow({ where: { name: "Administrator" } })).id } } } });
    const leaver = await db.user.findUniqueOrThrow({ where: { email: `p6@${DOMAIN}` } });
    await db.session.create({ data: { tokenHash: `p163-${Date.now()}`, userId: leaver.id, expiresAt: new Date(Date.now() + 3600_000) } });

    people = [person(2, { accountEnabled: false }), person(3), person(4), person(5)];
    await saveSetting("entraSync", { daily: false, groupId: "", createUsers: true, updateProfiles: false, turnOffLeavers: true, ...PHASE_480_OFF });
    // The first run turns off the disabled one; the missing ones (1, an administrator, and 6)
    // wait for a second run to agree.
    expect(await runEntraSync()).toMatchObject({ turnedOff: 1, kept: 0 });
    expect((await db.user.findUniqueOrThrow({ where: { id: leaver.id } })).isActive).toBe(true);
    expect((await getSetting("entraSyncState")).missing.sort()).toEqual([oid(1), oid(6)]);
    const r = await runEntraSync();
    expect(r).toMatchObject({ turnedOff: 1, kept: 1 });
    const after = await db.user.findMany({ where: { email: { in: [`p1@${DOMAIN}`, `p2@${DOMAIN}`, `p6@${DOMAIN}`] } }, orderBy: { email: "asc" } });
    expect(after.map((u) => u.isActive)).toEqual([true, false, false]);
    expect(await db.session.count({ where: { userId: leaver.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "user.entra_turned_off", entityId: leaver.id } })).toBe(1);

    // Everyone left but one: a wrong group, so nobody is turned off, on either run.
    await db.user.updateMany({ where: { email: { endsWith: `@${DOMAIN}` } }, data: { isActive: true } });
    // Enough linked people that the safeguard (a quarter, at least 5) is what holds them back.
    for (let n = 20; n < 30; n++) await db.user.create({ data: { email: `p${n}@${DOMAIN}`, name: `P163 Person ${n}`, entraOid: oid(n) } });
    // A fresh start: nobody counts as missed by an earlier run.
    await saveSetting("entraSyncState", { at: null, ok: false, error: null, missing: [], result: null });
    people = [person(3)];
    await runEntraSync();
    const held = await runEntraSync();
    expect(held).toMatchObject({ turnedOff: 0 });
    expect((held as { note: string }).note).toMatch(/none were/);
    expect(await db.user.count({ where: { email: { endsWith: `@${DOMAIN}` }, isActive: false } })).toBe(0);
  });
});

describe("one group, the daily switch, and refusals", () => {
  it("reads only the group's members, with the advanced query header", async () => {
    people = [person(7), person(8)];
    groupMembers = [oid(8)];
    await saveSetting("entraSync", { daily: false, groupId: GROUP, createUsers: true, updateProfiles: false, turnOffLeavers: false, ...PHASE_480_OFF });
    const r = await runEntraSync();
    expect(r).toMatchObject({ fetched: 1, created: 1 });
    const call = seen.findLast((s) => s.path.includes("/transitiveMembers/"));
    expect(call?.consistency).toBe("eventual");
    expect(call?.path).toContain("$count=true");
    expect(await db.user.count({ where: { email: `p7@${DOMAIN}` } })).toBe(0);
  });

  it("runs nightly only when Setup says so, and keeps Graph's refusal for Setup to show", async () => {
    await saveSetting("entraSync", { daily: false, groupId: "", createUsers: true, updateProfiles: false, turnOffLeavers: false, ...PHASE_480_OFF });
    expect(await dailyEntraSync()).toEqual({ notRun: "off" });
    await saveSetting("entraSync", { daily: true, groupId: "", createUsers: true, updateProfiles: false, turnOffLeavers: false, ...PHASE_480_OFF });
    refuse = true;
    await expect(dailyEntraSync()).rejects.toThrow(/User\.Read\.All/);
    const state = await getSetting("entraSyncState");
    expect([state.ok, state.error]).toEqual([false, expect.stringContaining("Insufficient privileges")]);
  });
});
