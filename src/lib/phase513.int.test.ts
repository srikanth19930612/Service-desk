// Phase 513: the automations against the database. Each person gets one mail with only what concerns
// them; nothing is told twice; management hears of the first escalation; what happened before it was
// switched on is no news; a customer never gets one; the desk's own reminder keeps quiet meanwhile.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { kindOf } from "@/lib/automation-manager/catalogue";
import { managementPeople, previewOf, restartOf, runDueAutomations, sampleMail, sendTest } from "@/lib/automation-manager/engine";
import { loadCalendar } from "@/lib/requests/calendar";
import { raiseEscalation, raiseTechnicianEscalation } from "@/lib/requests/escalations";
import { addComment, createRequest } from "@/lib/requests/service";
import { sendServiceContractReminders } from "@/lib/service-contracts/service";
import { DAY_MS, isoDay } from "@/lib/service-contracts/terms";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "p513.int.test";
const P = "INTP513 ";
const day = (n: number) => new Date(Date.parse(isoDay(new Date())) + n * DAY_MS);
const YESTERDAY = new Date(Date.now() - 2 * DAY_MS);
let saved: { management: { userIds: string[] }; portal: Awaited<ReturnType<typeof getSetting<"portal">>> };
let number = 0;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  const kids = (await db.serviceContract.findMany({ where: { customerId: { in: cids } }, select: { id: true } })).map((c) => c.id);
  const aids = (await db.automation.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((a) => a.id);
  await db.automationRun.deleteMany({ where: { name: { startsWith: P } } });
  await db.automation.deleteMany({ where: { id: { in: aids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...kids, ...aids] } }, { subject: { contains: P } }, { toAddresses: { hasSome: ["boss", "ravi", "asha", "client", "left", "director", "writer", "night-shift"].map((n) => `${n}@${MARK}`) } }] } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids, ...kids, ...aids] } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.serviceContract.deleteMany({ where: { id: { in: kids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
}

const person = (name: string, more: object = {}) => db.user.create({ data: { email: `${name}@${MARK}`, name: `P513 ${name}`, userType: "TECHNICIAN", ...more } });
const contract = (customerId: string, name: string, ends: number, ownerId: string | null, more: object = {}) =>
  db.serviceContract.create({ data: { number: 513_000 + ++number, name: P + name, kind: "AMC", customerId, startDate: day(ends - 364), endDate: day(ends), ownerId, ...more } });
const automation = (kind: string, recipients: string[], params: object = {}, more: object = {}) =>
  db.automation.create({ data: { kind, name: `${P}${kind} ${++number}`, params: { ...kindOf(kind)!.defaults, ...params }, recipients, isActive: true, activatedAt: YESTERDAY, ...more } });
const mailsOf = (id: string) => db.emailMessage.findMany({ where: { entityType: "Automation", entityId: id }, orderBy: { createdAt: "asc" } });
const runsOf = (id: string) => db.automationRun.findMany({ where: { automationId: id }, orderBy: { at: "asc" } });
/** The list goes out again: as if its last time were yesterday. */
const again = (id: string) => db.automation.update({ where: { id }, data: { lastRunAt: YESTERDAY } });
const settle = (id: string) => db.automation.update({ where: { id }, data: { isActive: false } });

let customerId = "";
let siteId = "";
let boss: { id: string; name: string; email: string };
let ravi: typeof boss;
let asha: typeof boss;
let client: typeof boss;

beforeAll(async () => {
  await cleanup();
  saved = { management: await getSetting("managementList"), portal: await getSetting("portal") };
  const site = await db.site.create({ data: { name: `${P}Plant`, customer: { create: { name: `${P}Works` } } } });
  siteId = site.id;
  customerId = site.customerId!;
  boss = await person("boss");
  ravi = await person("ravi");
  asha = await person("asha");
  client = await person("client", { userType: "REQUESTER", customerId, siteId });
  await saveSetting("managementList", { userIds: [boss.id] });
});
afterAll(async () => {
  await cleanup();
  await saveSetting("managementList", saved.management);
  await saveSetting("portal", saved.portal);
  await db.$disconnect();
});

describe("contracts about to end", () => {
  it("are one list to each owner and one to management, told once for each step", async () => {
    const mine = await contract(customerId, "Ravi one", 5, ravi.id);
    await contract(customerId, "Ravi two", 28, ravi.id);
    await contract(customerId, "Asha one", 55, asha.id);
    await contract(customerId, "Far away", 200, ravi.id);
    await contract(customerId, "Canceled", 6, ravi.id, { canceledAt: new Date() });
    await contract(customerId, "Warranty", 6, ravi.id, { kind: "WARRANTY" });
    const a = await automation("contract.ending", ["owner", `user:${boss.id}`]);
    await runDueAutomations();
    // Ravi's two lines are in one mail; the one line of Asha is about that contract.
    const toRavi = (await mailsOf(a.id)).find((m) => m.toAddresses.includes(ravi.email))!;
    expect(toRavi.toAddresses).toEqual([ravi.email]);
    expect(toRavi.subject).toBe("2 contracts about to end");
    expect(toRavi.textBody).toContain(`${P}Ravi one`);
    expect(toRavi.textBody).toContain("5 days");
    for (const other of ["Asha one", "Far away", "Canceled", "Warranty"]) expect(toRavi.textBody).not.toContain(other);
    const toAsha = await db.emailMessage.findFirstOrThrow({ where: { toAddresses: { has: asha.email } } });
    expect(toAsha.subject).toBe("1 contract about to end");
    expect(toAsha.entityType).toBe("ServiceContract");
    const toBoss = await db.emailMessage.findFirstOrThrow({ where: { toAddresses: { has: boss.email } } });
    for (const line of ["Ravi one", "Ravi two", "Asha one"]) expect(toBoss.textBody).toContain(P + line);
    const [run] = await runsOf(a.id);
    expect(run).toMatchObject({ status: "SENT" });
    expect(run.people).toEqual(expect.arrayContaining([boss.name, ravi.name, asha.name]));

    // The desk's own reminder does not tell of them as well.
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id: mine.id } })).remindedForEnd).toEqual(mine.endDate);

    // Tomorrow there is nothing new, so nothing goes out.
    await again(a.id);
    await runDueAutomations();
    expect(await runsOf(a.id)).toHaveLength(1);
    const look = await previewOf(kindOf("contract.ending")!, kindOf("contract.ending")!.defaults, ["owner"], a.id);
    expect(look).toMatchObject({ items: 0, mails: 0 });
    expect(look.told).toBeGreaterThanOrEqual(3);

    // The end date moves: its steps start over.
    await db.serviceContract.update({ where: { id: mine.id }, data: { endDate: day(6) } });
    await again(a.id);
    await runDueAutomations();
    const second = (await mailsOf(a.id)).length + (await db.emailMessage.count({ where: { entityId: mine.id, toAddresses: { has: ravi.email } } }));
    expect(second).toBeGreaterThanOrEqual(2);
    await settle(a.id);
  });

  it("wait for their time of day, and are quiet when they were switched on after it", async () => {
    const a = await automation("contract.ending", [`user:${boss.id}`], {}, { activatedAt: new Date() });
    await runDueAutomations();
    expect(await runsOf(a.id)).toEqual([]);
    await settle(a.id);
  });

  it("keep the desk's own reminder quiet for their kinds of contract only", async () => {
    const amc = await contract(customerId, "Quiet AMC", 20, asha.id);
    const other = await contract(customerId, "Loud warranty", 20, asha.id, { kind: "WARRANTY" });
    const a = await automation("contract.ending", ["owner"], {}, { activatedAt: new Date() });
    await sendServiceContractReminders();
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id: amc.id } })).remindedForEnd).toBeNull();
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id: other.id } })).remindedForEnd).toEqual(other.endDate);
    // Switched off, the desk's own reminder is back.
    await settle(a.id);
    await sendServiceContractReminders();
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id: amc.id } })).remindedForEnd).toEqual(amc.endDate);
  });
});

describe("contracts that ended", () => {
  it("are listed every week until they are renewed, and name a contract that may be the renewal", async () => {
    const old = await contract(customerId, "Lift support", -20, asha.id);
    const next = await contract(customerId, "Lift support again", 345, asha.id);
    const a = await automation("contract.ended", ["owner"], { weekday: String(new Date().getDay()) }, { activatedAt: new Date(Date.now() - 9 * DAY_MS) });
    await runDueAutomations();
    const text = async () => (await db.emailMessage.findMany({ where: { toAddresses: { has: asha.email }, OR: [{ entityId: a.id }, { entityId: old.id }] }, orderBy: { createdAt: "asc" } })).map((m) => m.textBody);
    expect((await text())[0]).toContain(`SC-${next.number} may be its renewal`);
    await db.automation.update({ where: { id: a.id }, data: { lastRunAt: new Date(Date.now() - 9 * DAY_MS) } });
    await runDueAutomations();
    expect(await text()).toHaveLength(2);
    await db.serviceContract.update({ where: { id: next.id }, data: { renewedFromId: old.id } });
    await db.automation.update({ where: { id: a.id }, data: { lastRunAt: new Date(Date.now() - 9 * DAY_MS) } });
    await runDueAutomations();
    expect(await text()).toHaveLength(2);
    await settle(a.id);
  });
});

describe("escalations", () => {
  const raise = async (subject: string, technicianId: string | null = ravi.id) => createRequest({ kind: "INCIDENT", subject: P + subject, description: "The line is down.", requesterId: client.id, technicianId, siteId }, { id: client.id, name: client.name, type: "user" }, { source: "email" });
  const mails = (id: string, to = boss.email) => db.emailMessage.findMany({ where: { entityType: "Request", entityId: id, toAddresses: { has: to }, subject: { contains: "escalated" } } });

  it("reach management at the first one, once, with the reason and the conversation", async () => {
    await saveSetting("portal", { ...saved.portal, allowEscalate: true, escalateToManager: false, escalationUserIds: [], escalationGroupId: "" });
    const before = await raise("Old news");
    await raiseEscalation(before.id, "Before it was on", { id: client.id, name: client.name, type: "user" });
    const a = await automation("escalation.raised", ["management"], {}, { activatedAt: new Date() });
    const r = await raise("Press stopped");
    await addComment(r.id, { kind: "REPLY", body: "We are looking at it." }, { id: ravi.id, name: ravi.name, type: "user" });
    await addComment(r.id, { kind: "NOTE", body: "Private: the customer owes us money." }, { id: ravi.id, name: ravi.name, type: "user" });
    await raiseEscalation(r.id, "Nobody came", { id: client.id, name: client.name, type: "user" });
    await runDueAutomations();
    const [mail, ...more] = await mails(r.id);
    expect(more).toEqual([]);
    expect(mail.subject).toContain("A request is escalated");
    expect(mail.textBody).toContain("Nobody came");
    expect(mail.textBody).toContain("We are looking at it.");
    expect(mail.textBody).not.toContain("owes us money");
    // What was escalated before it was switched on is no news.
    expect(await mails(before.id)).toEqual([]);
    await runDueAutomations();
    expect(await mails(r.id)).toHaveLength(1);
    // Never the customer.
    expect((await db.emailMessage.findMany({ where: { entityId: r.id, subject: { contains: "A request is escalated" } } })).flatMap((m) => m.toAddresses)).toEqual([boss.email]);
    await settle(a.id);
  });

  it("are not told again to someone the escalation itself was mailed to", async () => {
    const a = await automation("escalation.raised", ["management"], {}, { activatedAt: new Date() });
    const r = await raise("Told already");
    await raiseTechnicianEscalation(r.id, "Please decide", { userIds: [boss.id], groupId: "" }, { id: ravi.id, name: ravi.name, type: "user" });
    await runDueAutomations();
    expect((await mails(r.id)).filter((m) => m.subject.startsWith("A request is escalated"))).toEqual([]);
    expect(await runsOf(a.id)).toEqual([]);
    await settle(a.id);
  });
});

describe("who gets them", () => {
  it("is never a customer or someone who left, and a line nobody hears of is not counted as told", async () => {
    const left = await person("left", { isActive: false });
    await saveSetting("managementList", { userIds: [boss.id, left.id, client.id] });
    expect((await managementPeople()).map((p) => p.id)).toEqual([boss.id]);
    await saveSetting("managementList", { userIds: [boss.id] });

    const nobody = await contract(customerId, "No owner", 3, null);
    const a = await automation("contract.ending", ["renewalOwner", `user:${client.id}`, `user:${left.id}`], { kinds: ["AMC"] });
    await runDueAutomations();
    expect(await db.automationMark.count({ where: { automationId: a.id, key: { startsWith: nobody.id } } })).toBe(0);
    expect(await db.emailMessage.count({ where: { toAddresses: { hasSome: [client.email, left.email] }, OR: [{ entityId: a.id }, { entityType: "ServiceContract" }] } })).toBe(0);
    // An owner is chosen: now it is told.
    await db.serviceContract.update({ where: { id: nobody.id }, data: { ownerId: asha.id } });
    await again(a.id);
    await runDueAutomations();
    expect(await db.automationMark.count({ where: { automationId: a.id, key: { startsWith: nobody.id } } })).toBe(1);
    await settle(a.id);
  });

  it("is a technician or someone of the company's own directory, never a requester who once wrote in", async () => {
    const director = await person("director", { userType: "REQUESTER", entraOid: `p513-${Date.now()}` });
    const writer = await person("writer", { userType: "REQUESTER" });
    await saveSetting("managementList", { userIds: [boss.id, director.id, writer.id] });
    expect((await managementPeople()).map((p) => p.id)).toEqual([boss.id, director.id]);
    await saveSetting("managementList", { userIds: [boss.id] });

    // A group's mailbox that is nobody's is mailed; a member who is a customer's, or a mailbox that is a requester's, is not.
    const group = (name: string, email: string | null, members: string[]) => db.technicianGroup.create({ data: { name: `${P}${name} ${Date.now()}`, email, members: { create: members.map((userId) => ({ userId })) } } });
    const [box, mixed, borrowed] = [await group("box", `night-shift@${MARK}`, []), await group("mixed", null, [ravi.id, client.id]), await group("borrowed", writer.email, [])];
    const a = await automation("request.unpicked", ["group"], { minutes: "15", clock: "all" }, { activatedAt: new Date(Date.now() - 60_000) });
    const ids: string[] = [];
    for (const g of [box, mixed, borrowed]) {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}for ${g.name}`, description: "Nobody yet.", requesterId: client.id, groupId: g.id, siteId }, { id: client.id, name: client.name, type: "user" }, { source: "email" });
      await db.request.update({ where: { id: r.id }, data: { createdAt: new Date(Date.now() - 15 * 60_000 - 20_000), groupSince: null, technicianId: null } });
      ids.push(r.id);
    }
    await runDueAutomations();
    const told = async (id: string) => (await db.emailMessage.findMany({ where: { entityType: "Request", entityId: id, subject: { contains: "Nobody has taken" } } })).flatMap((m) => m.toAddresses);
    expect(await told(ids[0])).toEqual([`night-shift@${MARK}`]);
    expect(await told(ids[1])).toEqual([ravi.email]);
    expect(await told(ids[2])).toEqual([]);
    await settle(a.id);
    await db.request.updateMany({ where: { id: { in: ids } }, data: { groupId: null } });
    await db.technicianGroup.deleteMany({ where: { id: { in: [box.id, mixed.id, borrowed.id] } } });
  });

  it("a test goes to whoever asks, and counts nothing as told", async () => {
    const kind = kindOf("contract.ending")!;
    const marks = await db.automationMark.count();
    expect(await sendTest(kind, `${P}try`, kind.defaults, asha)).toBe(true);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { subject: { startsWith: "[Test]" }, toAddresses: { has: asha.email } } });
    expect(mail.toAddresses).toEqual([asha.email]);
    expect(await db.automationMark.count()).toBe(marks);
    await db.emailMessage.delete({ where: { id: mail.id } });
  });
});

describe("settings changed while it is on", () => {
  it("take in nothing from before, miss nothing since it last looked, and send no list twice a day", async () => {
    const cal = await loadCalendar(null);
    const now = new Date("2026-12-28T10:00:00+05:30");
    const looked = new Date("2026-12-28T09:58:00+05:30");
    const low = kindOf("feedback.low")!;
    const on = { params: low.defaults, activatedAt: YESTERDAY, lastRunAt: looked };
    expect(restartOf(low, on, low.defaults, cal, now)).toEqual({});
    const wider = low.fields[0].options!.find((o) => o.value !== low.defaults.score)!.value;
    expect(restartOf(low, on, { ...low.defaults, score: wider }, cal, now)).toEqual({ activatedAt: looked });
    const list = kindOf("contract.ending")!;
    expect(restartOf(list, { params: list.defaults, activatedAt: YESTERDAY, lastRunAt: looked }, { ...list.defaults, time: "09:30" }, cal, now)).toEqual({ lastRunAt: now });
    // Nine o'clock is just over and it has not gone out yet: it still does.
    expect(restartOf(list, { params: list.defaults, activatedAt: YESTERDAY, lastRunAt: new Date("2026-12-27T09:01:00+05:30") }, { ...list.defaults, days: ["30"] }, cal, now)).toEqual({});
  });
});

describe("one that fails", () => {
  it("is kept in the list, tried again, and does not hold up the others", async () => {
    const bad = await db.automation.create({ data: { kind: "contract.ending", name: `${P}bad`, params: kindOf("contract.ending")!.defaults, recipients: [`user:${asha.id}`], isActive: true, activatedAt: YESTERDAY, lastRunAt: YESTERDAY } });
    // The database refuses the mark of a list: its key is taken by nobody, but the run cannot write.
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION p513_refuse() RETURNS trigger AS $$ BEGIN IF NEW."automationId" = '${bad.id}' THEN RAISE EXCEPTION 'refused for the test'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER p513_refuse BEFORE INSERT ON "AutomationMark" FOR EACH ROW EXECUTE FUNCTION p513_refuse()`);
    const good = await automation("summary.daily", [`user:${asha.id}`], { on: "all" });
    try {
      await expect(runDueAutomations()).rejects.toThrow(/Automations that failed: INTP513 bad/);
      // Five minutes later it fails the same way: one line in the list, not one more.
      await expect(runDueAutomations()).rejects.toThrow(/INTP513 bad/);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER p513_refuse ON "AutomationMark"`);
      await db.$executeRawUnsafe(`DROP FUNCTION p513_refuse()`);
    }
    expect((await runsOf(good.id)).map((r) => r.status)).toEqual(["SENT"]);
    const [failed] = await runsOf(bad.id);
    expect(failed).toMatchObject({ status: "FAILED", mails: 0 });
    expect((await db.automation.findUniqueOrThrow({ where: { id: bad.id } })).lastRunAt).toEqual(YESTERDAY);
    await runDueAutomations();
    expect((await runsOf(bad.id)).map((r) => r.status)).toEqual(["FAILED", "SENT"]);
    await settle(bad.id);
    await settle(good.id);
  });
});

describe("every ready-made one", () => {
  it("can look at a real database without failing, and says nothing of a password", async () => {
    for (const { key } of [...(await import("@/lib/automation-manager/catalogue")).AUTOMATION_KINDS]) {
      const kind = kindOf(key)!;
      const look = await previewOf(kind, kind.defaults, kind.defaultRecipients);
      expect(look.items, key).toBeGreaterThanOrEqual(0);
      const mail = await sampleMail(kind, kind.title, kind.defaults);
      if (key === "password.due" && mail) expect(mail.text).not.toMatch(/username|user name/i);
    }
  });
});
