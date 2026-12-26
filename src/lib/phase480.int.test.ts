// Phase 480: a sync from Microsoft Entra ID that brings everything it has about a person: their
// manager (Reports to), phones, office and address, departments the desk lacks, and a requester's
// site. Against a stand-in for Microsoft's sign-in and Graph with one group. Also: what someone
// typed is not wiped, a second run changes nothing, and the preview writes nothing.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { EntraManager, EntraUser } from "@/lib/auth/entra-plan";
import { previewEntraSync, runEntraSync, type SyncPreview, type SyncResult } from "@/lib/auth/entra-sync";
import { db } from "@/lib/db";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { CLEARED_DETAILS } from "@/lib/privacy/anonymize";
import { nextManager } from "@/lib/requests/escalation-chain";
import { sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

const DOMAIN = "p480.int.test";
const P = "P480 ";
const TENANT = "0d0d0d0d-4800-2222-3333-444444444444";
const CLIENT = "c3c3c3c3-4800-bbbb-cccc-dddddddddddd";
const GROUP = "9a9a9a9a-4800-2222-3333-444444444444";
const KEY = Buffer.alloc(32, 7).toString("base64");
const env = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL, graph: process.env.MICROSOFT_GRAPH_URL };
const started = new Date();
const ON = { daily: false, groupId: GROUP, createUsers: true, updateProfiles: true, turnOffLeavers: false, managers: true, createDepartments: true, sites: true };

let server: Server;
/** The whole tenant; the group holds the ids listed. */
let people: EntraUser[] = [];
let group: number[] = [];
let before: { signIn: Awaited<ReturnType<typeof getSetting<"entraSignIn">>>; sync: Awaited<ReturnType<typeof getSetting<"entraSync">>>; state: Awaited<ReturnType<typeof getSetting<"entraSyncState">>> };

const oid = (n: number) => `00000000-0000-4000-9480-${String(n).padStart(12, "0")}`;
const mail = (n: number) => `p${n}@${DOMAIN}`;
const boss = (n: number, over: Partial<EntraManager> = {}): EntraManager => ({ id: oid(n), displayName: `${P}Person ${n}`, accountEnabled: true, ...over });
const person = (n: number, over: Partial<EntraUser> = {}): EntraUser => ({ id: oid(n), displayName: `${P}Person ${n}`, userPrincipalName: mail(n), accountEnabled: true, userType: "Member", jobTitle: null, mobilePhone: null, businessPhones: [], employeeId: null, department: null, manager: null, ...over });
const byMail = (n: number) => db.user.findUniqueOrThrow({ where: { email: mail(n) }, include: { reportingTo: { select: { email: true } }, department: { select: { name: true, siteId: true } }, site: { select: { name: true } } } });
const run = async () => (await runEntraSync()) as SyncResult;
const details = async () => (await getSetting("entraSyncState")).result!.details!;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: `@${DOMAIN}` } }, select: { id: true } })).map((u) => u.id);
  const departments = (await db.department.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((d) => d.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...departments] } }, { action: "entra.sync", createdAt: { gte: started } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.department.deleteMany({ where: { id: { in: departments } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  before = { signIn: await getSetting("entraSignIn"), sync: await getSetting("entraSync"), state: await getSetting("entraSyncState") };
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === `/${TENANT}/oauth2/v2.0/token`) return json(200, { access_token: "p480-token", expires_in: 3600 });
    const members = people.filter((p) => group.some((n) => oid(n) === p.id));
    // As Graph does it: a group's members come without their manager, asked for or not.
    if (url.pathname === `/v1.0/groups/${GROUP}/transitiveMembers/microsoft.graph.user`) return json(200, { value: members.map((m) => ({ ...m, manager: undefined })) });
    if (url.pathname === "/v1.0/users") {
      const managers = (url.searchParams.get("$expand") ?? "").startsWith("manager(");
      return json(200, { value: people.map((p) => ({ id: p.id, ...(managers && p.manager ? { manager: p.manager } : {}) })) });
    }
    json(404, { error: { code: "Request_ResourceNotFound", message: "Not found." } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { MICROSOFT_LOGIN_URL: base, MICROSOFT_GRAPH_URL: base, SETTINGS_SECRET_KEY: KEY });
  await saveSetting("entraSignIn", { enabled: false, tenant: TENANT, clientId: CLIENT, secret: sealSecret("p480-secret"), createUsers: false, passwordSignIn: "everyone" });
});

beforeEach(async () => {
  await cleanup();
  forgetGraphTokens();
  await saveSetting("entraSync", ON);
  await saveSetting("entraSyncState", { at: null, ok: false, error: null, missing: [], result: null });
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

/** 1 is a technician here already; 2 and 3 are added; 3 manages 2, and 1 manages 3. 9 is outside the group. */
const team = () => {
  people = [
    person(1, { manager: boss(9), department: `${P}Works`, officeLocation: `${P}north yard`, mobilePhone: "+91 9 1" }),
    person(2, { manager: boss(3), department: `${P}works `, officeLocation: `${P}North Yard`, businessPhones: ["+91 40 2"], mobilePhone: "+91 9 2", givenName: "Asha", surname: "Rao", companyName: "Contoso Works", city: "Testville", mail: `asha.rao@${DOMAIN}` }),
    person(3, { manager: boss(1), department: `${P}Stores`, officeLocation: "Room 12" }),
    person(9),
  ];
  group = [1, 2, 3];
};
const technician = async (over = {}) => db.user.create({ data: { email: mail(1), name: `${P}Person 1`, userType: "TECHNICIAN", entraOid: oid(1), ...over } });

describe("everything the directory has about a person", () => {
  it("fills in managers, phones, office, missing departments and a requester's site; a second run changes nothing", async () => {
    team();
    await technician();
    const site = await db.site.create({ data: { name: `${P}North Yard` } });

    expect(await run()).toMatchObject({ fetched: 3, created: 2, updated: 1, managers: 2, departmentsMade: 2 });
    const [one, two, three] = [await byMail(1), await byMail(2), await byMail(3)];
    // Both were added in this run, and still one reports to the other.
    expect([two.reportingTo?.email, three.reportingTo?.email]).toEqual([mail(3), mail(1)]);
    expect([two.phone, two.mobile, two.firstName, two.lastName, two.company, two.city, two.otherEmail, two.officeLocation]).toEqual(["+91 40 2", "+91 9 2", "Asha", "Rao", "Contoso Works", "Testville", `asha.rao@${DOMAIN}`, `${P}North Yard`]);
    expect([one.mobile, one.officeLocation]).toEqual(["+91 9 1", `${P}north yard`]);
    // The same department in two spellings is made once, without a site.
    expect(await db.department.count({ where: { name: { startsWith: P } } })).toBe(2);
    expect([one.departmentId, one.department?.siteId]).toEqual([two.departmentId, null]);
    // The requester gets the site named like their office; the technician, whose site decides what they see, does not.
    expect([two.siteId, one.siteId, three.siteId]).toEqual([site.id, null, null]);
    // Escalations go up the lines just filled in.
    expect((await nextManager(db, two.id, []))?.id).toBe(one.id);

    const d = await details();
    expect(d.managers.left).toEqual([{ id: one.id, managerId: null, manager: `${P}Person 9`, why: "outside" }]);
    expect(d.offices.unmatched).toEqual([{ name: "Room 12", people: 1 }]);
    expect(d.offices.technicians).toBe(1);
    expect(d.departments.made.sort()).toEqual([`${P}Stores`, `${P}Works`]);
    expect(d.escalation.without.map((t) => t.id)).toContain(one.id);
    expect(d.escalation.otherManagers.find((m) => m.id === three.id)).toEqual({ id: three.id, people: 1 });
    // One entry per manager, with ids only.
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: "user.entra_manager", entityId: two.id } });
    expect(entry.changes).toEqual({ reportingToId: three.id, was: null, by: "sync" });

    expect(await run()).toMatchObject({ created: 0, linked: 0, updated: 0, managers: 0, departmentsMade: 0 });
    expect(await db.auditLog.count({ where: { action: "user.entra_manager", entityId: { in: [one.id, two.id, three.id] } } })).toBe(2);
    expect((await details()).fields.reportingToId).toEqual({ has: 3, changes: 0 });
  });

  it("keeps what was typed when Microsoft has nothing, and takes Microsoft's when both have a value", async () => {
    people = [person(1, { mobilePhone: "+91 9 1" }), person(2, { manager: boss(3) }), person(3, { manager: null })];
    group = [1, 2, 3];
    const one = await technician({ phone: "100", mobile: "200", city: "Oldtown" });
    const two = await db.user.create({ data: { email: mail(2), name: "x", entraOid: oid(2), reportingToId: one.id } });
    const three = await db.user.create({ data: { email: mail(3), name: "x", entraOid: oid(3), reportingToId: one.id } });
    await run();
    const after = await byMail(1);
    expect([after.phone, after.mobile, after.city]).toEqual(["100", "+91 9 1", "Oldtown"]);
    // 2 has a manager in Microsoft: theirs now. 3 has none there: the one set here stays.
    expect([(await byMail(2)).reportingToId, (await byMail(3)).reportingToId]).toEqual([three.id, one.id]);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.entra_manager", entityId: two.id } })).changes).toMatchObject({ was: one.id });
  });

  it("never closes a circle with a line set by hand, and lists it", async () => {
    people = [person(1, { manager: boss(2) }), person(2)];
    group = [1, 2];
    const one = await technician();
    const two = await db.user.create({ data: { email: mail(2), name: "x", entraOid: oid(2), reportingToId: one.id } });
    expect(await run()).toMatchObject({ managers: 0 });
    expect((await byMail(1)).reportingToId).toBeNull();
    expect((await details()).managers.left).toEqual([{ id: one.id, managerId: two.id, manager: null, why: "circle" }]);
  });

  it("leaves managers, new departments and sites alone while their switches are off", async () => {
    team();
    await technician();
    await db.site.create({ data: { name: `${P}North Yard` } });
    await saveSetting("entraSync", { ...ON, managers: false, createDepartments: false, sites: false });
    expect(await run()).toMatchObject({ created: 2, managers: 0, departmentsMade: 0 });
    const two = await byMail(2);
    expect([two.reportingToId, two.departmentId, two.siteId, two.mobile]).toEqual([null, null, null, "+91 9 2"]);
    const d = await details();
    expect([d.managers.on, d.departments.on, d.offices.on]).toEqual([false, false, false]);
    expect(d.departments.unknown.map((x) => [x.name, x.people])).toEqual([
      [`${P}Works`, 2],
      [`${P}Stores`, 1],
    ]);
  });
});

describe("the preview", () => {
  it("counts what the next sync would do, with the switches off too, and writes nothing", async () => {
    team();
    const one = await technician();
    await db.site.create({ data: { name: `${P}North Yard` } });
    await saveSetting("entraSync", { ...ON, managers: false, createDepartments: false, sites: false });
    // A state worth keeping: who was missing last time.
    await saveSetting("entraSyncState", { at: "2026-12-26T02:45:00.000Z", ok: true, error: null, missing: [oid(70)], result: null });
    const snapshot = async () => ({ state: await getSetting("entraSyncState"), settings: await getSetting("entraSync"), users: await db.user.count(), departments: await db.department.count(), audits: await db.auditLog.count({ where: { action: { startsWith: "entra" }, createdAt: { gte: started } } }), one: await db.user.findUniqueOrThrow({ where: { id: one.id } }) });
    const was = await snapshot();

    const p = (await previewEntraSync()) as SyncPreview;
    expect(p).toMatchObject({ fetched: 3, created: 2, updated: 1 });
    expect(p.details.fields.reportingToId).toEqual({ has: 3, changes: 2 });
    expect(p.details.fields.departmentId).toEqual({ has: 3, changes: 3 });
    // The technician's office is a site too, and still changes nothing.
    expect(p.details.fields.siteId).toEqual({ has: 2, changes: 1 });
    expect(p.details.departments).toMatchObject({ on: false, unknown: [] });
    expect(p.details.departments.made.sort()).toEqual([`${P}Stores`, `${P}Works`]);
    expect(p.details.managers.left.map((l) => [l.id, l.why])).toEqual([[one.id, "outside"]]);
    // Someone about to be added is named, although there is no account yet.
    expect(p.names[p.details.escalation.otherManagers.find((m) => m.id.startsWith("new:"))!.id]).toBe(`${P}Person 3`);
    expect(await snapshot()).toEqual(was);

    // And the run then does what the preview said.
    await saveSetting("entraSync", ON);
    const r = await run();
    expect([r.created, r.updated, r.managers, r.departmentsMade]).toEqual([p.created, p.updated, p.details.fields.reportingToId.changes, p.details.departments.made.length]);
  });

  it("shows who would be added while adding is off, when asked, and still adds no one", async () => {
    team();
    await technician();
    await saveSetting("entraSync", { ...ON, createUsers: false });
    const p = (await previewEntraSync()) as SyncPreview;
    expect([p.created, Object.values(p.names)]).toEqual([0, []]);

    const all = (await previewEntraSync({ adding: true })) as SyncPreview;
    expect([all.created, Object.values(all.names).sort()]).toEqual([2, [`${P}Person 2`, `${P}Person 3`]]);
    // Their managers and departments are counted with them; the page still says that adding is off.
    expect(all.details.fields.reportingToId.changes).toBe(2);
    expect(all.settings.createUsers).toBe(false);

    expect(await run()).toMatchObject({ created: 0, updated: 1 });
    expect(await db.user.count({ where: { email: { endsWith: `@${DOMAIN}` } } })).toBe(1);
  });
});

describe("privacy", () => {
  it("clears the new details when a person is anonymized", () => {
    for (const k of ["officeLocation", "company", "streetAddress", "city", "state", "postalCode", "country", "otherEmail"] as const) expect(CLEARED_DETAILS[k]).toBeNull();
  });
});
