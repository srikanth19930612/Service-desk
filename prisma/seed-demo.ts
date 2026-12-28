// Fills the demo desk (scripts/demo.mjs): made-up customers with their logins, contracts, visits and
// requests, a technician who left, and the automations. Only ever the database "sd_demo" on this PC.
// Requests, escalations and logins go through the desk's own code, so history, mails and logs are real.
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const url = new URL(process.env.DATABASE_URL ?? "postgres://none/none");
if (url.pathname !== "/sd_demo" || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error('This fills the demo database "sd_demo" on this PC only.');

/** Drops the demo database and makes an empty one. */
async function clear() {
  const server = new URL(url);
  server.pathname = "/postgres";
  const pg = new PrismaClient({ adapter: new PrismaPg({ connectionString: server.href }) });
  await pg.$executeRawUnsafe('DROP DATABASE IF EXISTS "sd_demo" WITH (FORCE)');
  await pg.$executeRawUnsafe('CREATE DATABASE "sd_demo"');
  await pg.$disconnect();
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms);
/** A day as contracts keep it: midnight UTC, `n` days from today. */
const day = (n: number) => new Date(Date.parse(new Date().toISOString().slice(0, 10)) + n * DAY);

async function fill() {
  const { db } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/auth/password");
  const { sealSecret } = await import("../src/lib/secret-box");
  const { saveSetting, getSetting } = await import("../src/lib/settings");
  const { createCredential, changePassword } = await import("../src/lib/vault/service");
  const { UNLOCK_HOURS } = await import("../src/lib/vault/kinds");
  const { saveAccess } = await import("../src/lib/vault/access");
  const { createRequest, addComment, updateRequest } = await import("../src/lib/requests/service");
  const { raiseEscalation, raiseTechnicianEscalation, passEscalationUp } = await import("../src/lib/requests/escalations");
  const { runDueAutomations } = await import("../src/lib/automation-manager/engine");
  const { AUTOMATION_KINDS } = await import("../src/lib/automation-manager/catalogue");

  // ---- people
  const roles = new Map((await db.role.findMany({ select: { id: true, name: true } })).map((r) => [r.name, r.id]));
  const groups = new Map((await db.technicianGroup.findMany({ select: { id: true, name: true } })).map((g) => [g.name, g.id]));
  const office = await db.site.findFirstOrThrow();
  const admin = await db.user.update({
    where: { email: process.env.SEED_ADMIN_EMAIL! },
    data: { name: "Priya Nair", jobTitle: "IT manager", totpSecret: sealSecret(process.env.DEMO_PHONE_SECRET!), totpEnabledAt: new Date() },
  });
  const staff = async (name: string, jobTitle: string, role: string, group: string | null, reportingToId: string | null, isActive = true) =>
    db.user.create({
      data: {
        name, jobTitle, email: `${name.toLowerCase().replace(" ", ".")}@demo.example`, userType: "TECHNICIAN", siteId: office.id, reportingToId, isActive,
        passwordHash: await hashPassword(process.env.SEED_ADMIN_PASSWORD!),
        roles: { create: { roleId: roles.get(role)! } },
        ...(group ? { technicianGroups: { create: { groupId: groups.get(group)! } } } : {}),
      },
    });
  const vikram = await staff("Vikram Shah", "Director", "Technician", null, null);
  await db.user.update({ where: { id: admin.id }, data: { reportingToId: vikram.id } });
  const rahul = await staff("Rahul Menon", "Service manager", "Technician", "Service Desk", admin.id);
  const arjun = await staff("Arjun Rao", "Network engineer", "Technician", "Network", rahul.id);
  const meera = await staff("Meera Iyer", "System engineer", "Technician", "Hardware", rahul.id);
  const kiran = await staff("Kiran Das", "Support engineer", "Technician", "Service Desk", rahul.id);
  const suresh = await staff("Suresh Pillai", "Network engineer", "Technician", "Network", rahul.id);

  // ---- customers and sites
  const customer = async (name: string, sites: string[], managerId: string) => {
    const c = await db.customer.create({ data: { name, accountManagerId: managerId, sites: { create: sites.map((s) => ({ name: s, operationalHoursId: office.operationalHoursId, holidayGroupId: office.holidayGroupId })) } }, include: { sites: true } });
    return { id: c.id, name, site: Object.fromEntries(c.sites.map((s) => [s.name, s.id])) };
  };
  const sunrise = await customer("Sunrise Textiles", ["Sunrise Mumbai Plant", "Sunrise Pune Warehouse", "Sunrise Delhi Office"], rahul.id);
  const lakeview = await customer("Lakeview Hospital", ["Lakeview Main Building", "Lakeview Diagnostic Centre"], rahul.id);
  const school = await customer("Green Valley School", ["Green Valley Campus"], meera.id);
  const harbour = await customer("Blue Harbour Logistics", ["Blue Harbour Yard", "Blue Harbour Head Office"], arjun.id);
  const hotel = await customer("Silver Palm Hotels", ["Silver Palm Goa"], rahul.id);
  const person = (name: string, customerId: string, siteId: string) => db.user.create({ data: { name, email: `${name.toLowerCase().replace(" ", ".")}@customer.example`, userType: "REQUESTER", customerId, siteId, loginEnabled: false } });
  const anita = await person("Anita Desai", sunrise.id, sunrise.site["Sunrise Mumbai Plant"]);
  const joseph = await person("Joseph Mathew", lakeview.id, lakeview.site["Lakeview Main Building"]);
  const kavya = await person("Kavya Reddy", school.id, school.site["Green Valley Campus"]);
  const imran = await person("Imran Sheikh", harbour.id, harbour.site["Blue Harbour Yard"]);

  // ---- passwords
  await saveSetting("managementList", { userIds: [vikram.id, admin.id] });
  const session = async (userId: string) => (await db.session.create({ data: { userId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + HOUR), vaultUnlockedUntil: new Date(Date.now() + UNLOCK_HOURS * HOUR) } })).id;
  const keeper = { id: admin.id, name: "Priya Nair", sessionId: await session(admin.id), ip: "10.0.0.21" };
  const everything = {};
  type Login = [name: string, kind: string, host: string, address: string, user: string, earlier?: number, rotate?: number, age?: number];
  const words = ["Coral", "Maple", "Falcon", "Copper", "Lotus", "Granite", "Amber", "Cedar", "Indigo", "Monsoon"];
  let n = 0;
  const madeUp = () => `${words[n % 10]}-${words[(n * 3 + 4) % 10]}-${1000 + ((n++ * 377) % 9000)}`;
  const kept: { id: string; name: string }[] = [];
  const keep = async (c: { id: string }, siteId: string, rows: Login[]) => {
    for (const [systemName, kind, hostname, address, username, earlier = 0, rotateEveryDays, age = 40] of rows) {
      const made = await createCredential(keeper, { systemName, kind, hostname: hostname || null, address, username, customerId: c.id, siteId, rotateEveryDays: rotateEveryDays ?? null, password: madeUp() }, null);
      for (let i = 0; i < earlier; i++) await changePassword(keeper, made.id, madeUp(), everything);
      // Spread over the past months, the newest password `age` days old.
      const secrets = await db.credentialSecret.findMany({ where: { credentialId: made.id }, orderBy: { version: "desc" } });
      for (const [i, s] of secrets.entries()) await db.credentialSecret.update({ where: { id: s.id }, data: { createdAt: ago((age + i * 85) * DAY), createdById: i % 2 ? arjun.id : meera.id } });
      await db.credential.update({ where: { id: made.id }, data: { passwordChangedAt: ago(age * DAY), createdAt: ago((age + secrets.length * 85) * DAY) } });
      kept.push({ id: made.id, name: systemName });
    }
  };
  const servers = (net: string, prefix: string, names: string[]): Login[] => names.map((name, i) => [name, "server", `${prefix}-SRV-${String(i + 1).padStart(2, "0")}`, `${net}.10.${11 + i}`, i % 4 === 3 ? "root" : "administrator", [5, 2, 0, 1, 3][i % 5], i < 2 ? 90 : undefined, i === 1 ? 118 : 30 + i * 6]);
  const switches = (net: string, prefix: string, count: number): Login[] => Array.from({ length: count }, (_, i): Login => [i ? `Access switch ${i}` : "Core switch", "switch", `${prefix}-SW-${String(i + 1).padStart(2, "0")}`, `${net}.20.${1 + i}`, "admin", i ? i % 3 : 5, undefined, 20 + i * 11]);
  await keep(sunrise, sunrise.site["Sunrise Mumbai Plant"], [
    ...servers("10.1", "SMP", ["Domain controller 1", "Domain controller 2", "File server", "Backup server", "ERP application server", "ERP database server", "Mail relay", "Print server", "Antivirus server", "Virtualisation host"]),
    ...switches("10.1", "SMP", 4),
    ["Main storage", "storage", "SMP-NAS-01", "10.1.30.5", "admin", 5, 180, 60],
    ["Backup storage", "storage", "SMP-NAS-02", "10.1.30.6", "admin", 1],
    ["ERP administrator", "application", "erp.sunrise.example", "10.1.10.15", "erpadmin", 5, 60, 75],
    ["Payroll software", "application", "payroll.sunrise.example", "10.1.10.15", "payadmin", 2],
    ["Attendance software", "application", "", "10.1.10.18", "supervisor", 0],
    ["Internet firewall", "firewall", "SMP-FW-01", "10.1.1.1", "admin", 5, 90, 35],
    ["Office Wi-Fi controller", "wifi", "SMP-WLC-01", "10.1.40.2", "admin", 1],
  ]);
  await keep(sunrise, sunrise.site["Sunrise Pune Warehouse"], [...servers("10.2", "SPW", ["File server", "Stock database server"]), ...switches("10.2", "SPW", 3), ["Camera recorder", "camera", "SPW-NVR-01", "10.2.50.4", "admin", 1], ["Warehouse firewall", "firewall", "SPW-FW-01", "10.2.1.1", "admin", 2]]);
  await keep(sunrise, sunrise.site["Sunrise Delhi Office"], [...switches("10.3", "SDO", 2), ["Office router", "router", "SDO-RT-01", "10.3.1.1", "admin", 1]]);
  await keep(lakeview, lakeview.site["Lakeview Main Building"], [...servers("10.4", "LMB", ["Hospital system server", "Imaging server", "Domain controller", "Backup server"]), ...switches("10.4", "LMB", 6), ["Imaging storage", "storage", "LMB-SAN-01", "10.4.30.5", "admin", 4, 90, 110], ["Hospital system administrator", "application", "his.lakeview.example", "10.4.10.11", "hisadmin", 5, 60, 20], ["Main firewall", "firewall", "LMB-FW-01", "10.4.1.1", "admin", 3]]);
  await keep(lakeview, lakeview.site["Lakeview Diagnostic Centre"], [...servers("10.5", "LDC", ["Reports server"]), ...switches("10.5", "LDC", 1)]);
  await keep(school, school.site["Green Valley Campus"], [...servers("10.6", "GVS", ["School server", "Library server"]), ...switches("10.6", "GVS", 3), ["Campus Wi-Fi", "wifi", "GVS-WLC-01", "10.6.40.2", "admin", 1], ["School management software", "application", "school.greenvalley.example", "10.6.10.11", "admin", 2]]);
  await keep(harbour, harbour.site["Blue Harbour Yard"], [...switches("10.7", "BHY", 2), ["Yard camera recorder", "camera", "BHY-NVR-01", "10.7.50.4", "admin", 0], ["Weighbridge software", "application", "", "10.7.10.12", "operator", 1]]);

  // Filling the desk is not work anyone did: the audit log starts with what people did.
  await db.auditLog.deleteMany({ where: { entityType: "Credential" } });
  await saveAccess(keeper, { userId: rahul.id, level: "CHANGE", allSites: true, customerIds: [], siteIds: [] });
  await saveAccess(keeper, { userId: arjun.id, level: "USE", allSites: false, customerIds: [sunrise.id], siteIds: [harbour.site["Blue Harbour Yard"]] });
  await saveAccess(keeper, { userId: meera.id, level: "CHANGE", allSites: false, customerIds: [lakeview.id, school.id], siteIds: [] });
  // What Suresh opened before he left: five are as he knew them, two were changed since.
  const opened = (name: string) => kept.find((k) => k.name === name)!;
  const open = async (who: { id: string; name: string }, login: { id: string; name: string }, action: "SHOWN" | "COPIED", ipAddress: string, at: Date) => {
    const c = await db.credential.findUniqueOrThrow({ where: { id: login.id }, select: { site: { select: { name: true } }, customer: { select: { name: true } } } });
    await db.credentialEvent.create({ data: { credentialId: login.id, label: login.name, actorId: who.id, actorName: who.name, action, detail: "Current password", ipAddress, at } });
    await db.auditLog.create({ data: { actorId: who.id, action: `credential.${action.toLowerCase()}`, entityType: "Credential", entityId: login.id, ipAddress, createdAt: at, changes: { name: login.name, site: c.site!.name, customer: c.customer!.name, detail: "Current password" } } });
  };
  for (const [i, name] of ["Internet firewall", "Office router", "Warehouse firewall", "Main firewall", "Camera recorder", "Backup storage"].entries()) await open(suresh, opened(name), i % 2 ? "COPIED" : "SHOWN", "10.0.0.33", ago((i < 1 ? 60 : 12 + i) * DAY));
  for (const [i, who] of [arjun, meera, arjun].entries()) await open(who, kept[i * 3], i ? "SHOWN" : "COPIED", "10.0.0.34", ago((3 + i * 5) * HOUR));
  await db.user.update({ where: { id: suresh.id }, data: { isActive: false } });

  // ---- contracts and visits
  let number = 0;
  const contract = async (c: { id: string }, name: string, kind: "AMC" | "CMC" | "OM", ends: number, ownerId: string, extra: Record<string, unknown> = {}) =>
    db.serviceContract.create({ data: { number: ++number, name, kind, customerId: c.id, startDate: day(ends - 364), endDate: day(ends), ownerId, value: 180_000 + number * 45_000, visitsPerYear: 4, createdById: admin.id, ...extra } });
  const plantAmc = await contract(sunrise, "Server and network maintenance", "AMC", 5, rahul.id);
  await contract(sunrise, "Warehouse cameras", "CMC", 22, arjun.id);
  const hospital = await contract(lakeview, "Data centre support", "CMC", 28, meera.id);
  await contract(lakeview, "On-site engineer", "OM", 54, rahul.id);
  await contract(school, "Campus network", "AMC", 58, meera.id);
  const yard = await contract(harbour, "Yard network and cameras", "AMC", 83, arjun.id);
  await contract(harbour, "Head office desktops", "AMC", 190, arjun.id);
  await contract(sunrise, "Delhi office desktops", "AMC", -12, rahul.id);
  await contract(school, "Computer lab", "AMC", -41, meera.id);
  await contract(hotel, "Hotel network", "CMC", -96, rahul.id);
  await contract(hotel, "Door lock system", "AMC", -20, rahul.id);
  await contract(hotel, "Door lock system 2027", "AMC", 340, rahul.id);
  await contract(lakeview, "Printer maintenance", "AMC", 220, meera.id);
  const visit = (contractId: string, siteId: string, n: number) => db.serviceVisit.create({ data: { contractId, siteId, plannedFor: day(n) } });
  await visit(plantAmc.id, sunrise.site["Sunrise Mumbai Plant"], 1);
  await visit(hospital.id, lakeview.site["Lakeview Main Building"], 3);
  await visit(yard.id, harbour.site["Blue Harbour Yard"], 6);
  await visit(plantAmc.id, sunrise.site["Sunrise Pune Warehouse"], -4);

  // ---- requests
  const [priorities, categories, statuses, modes] = await Promise.all([db.priority.findMany(), db.category.findMany(), db.status.findMany(), db.mode.findMany()]);
  const by = <T extends { name: string }>(rows: T[], name: string) => rows.find((r) => r.name === name) ?? rows[0];
  const status = (key: string) => statuses.find((s) => s.systemKey === key)!.id;
  const as = (u: { id: string; name: string }) => ({ id: u.id, name: u.name, type: "user" as const });
  type Ask = { who: typeof anita; subject: string; text: string; tech?: typeof arjun; group: string; priority: string; category: string; hours: number; reply?: string; again?: string };
  const ask = async (r: Ask) => {
    const made = await createRequest(
      { kind: "INCIDENT", subject: r.subject, description: r.text, requesterId: r.who.id, technicianId: r.tech?.id ?? null, groupId: groups.get(r.group)!, priorityId: by(priorities, r.priority).id, categoryId: by(categories, r.category).id, modeId: modes.find((m) => m.systemKey === "email")?.id ?? null, siteId: r.who.siteId },
      as(r.who), { source: "email" },
    );
    if (r.reply) await addComment(made.id, { kind: "REPLY", body: r.reply }, as(r.tech ?? rahul));
    if (r.again) await addComment(made.id, { kind: "REPLY", body: r.again }, as(r.who));
    const at = ago(r.hours * HOUR);
    const late = r.hours > 30;
    await db.request.update({ where: { id: made.id }, data: { createdAt: at, groupSince: at, lastActivityAt: ago((r.hours / 3) * HOUR), awaitingSince: r.again ? ago((r.hours / 3) * HOUR) : null, ...(late ? { resolutionDueAt: ago((r.hours - 24) * HOUR), isOverdue: true } : { isOverdue: false, isResponseOverdue: false }) } });
    // The conversation as it would have gone, spread over the time since.
    const comments = await db.requestComment.findMany({ where: { requestId: made.id }, orderBy: { createdAt: "asc" }, select: { id: true } });
    for (const [i, c] of comments.entries()) await db.requestComment.update({ where: { id: c.id }, data: { createdAt: ago((r.hours * (comments.length - i) * HOUR) / (comments.length + 1)) } });
    return made;
  };
  const gate = await ask({ who: anita, subject: "ERP is down on all billing counters", text: "Since 9 this morning nobody at the billing counters can open the ERP. Trucks are waiting at the gate and we cannot print invoices.", tech: arjun, group: "Applications", priority: "High", category: "Software", hours: 6, reply: "We are looking at the application server now. It ran out of disk space; I am clearing the old logs.", again: "It is still not working. We have 14 trucks waiting. Please send someone senior." });
  const scans = await ask({ who: joseph, subject: "Scans do not open in the imaging system", text: "Doctors on the second floor cannot open today's scans. The page stays white.", tech: meera, group: "Applications", priority: "High", category: "Software", hours: 28, reply: "The imaging storage is slow since last night. We are moving the older scans.", again: "Any update? The evening shift has started." });
  await ask({ who: imran, subject: "Weighbridge computer restarts by itself", text: "It restarts two or three times a day in the middle of weighing.", tech: kiran, group: "Hardware", priority: "Medium", category: "Hardware", hours: 74, reply: "Please leave it on tonight, we will test the memory remotely." });
  await ask({ who: kavya, subject: "Projector in class 7B shows no picture", text: "The projector turns on, but there is no picture from the laptop.", group: "Hardware", priority: "Medium", category: "Hardware", hours: 3 });
  await ask({ who: anita, subject: "New user for the stores department", text: "Please make an account for Sunita, she joins stores on Monday.", group: "Service Desk", priority: "Low", category: "Accounts", hours: 5 });
  for (const [i, subject] of ["No internet in the packing hall", "Internet slow at the main gate", "Wi-Fi drops in the canteen", "Network printer not reachable"].entries()) await ask({ who: anita, subject, text: "It started again today. It was fine for a few days after the last visit.", tech: arjun, group: "Network", priority: "Medium", category: "Network", hours: 20 + i * 2 });
  const keys = await ask({ who: joseph, subject: "Keyboard keys stuck at the reception", text: "Three keys do not work.", tech: kiran, group: "Hardware", priority: "Low", category: "Hardware", hours: 26 });
  await updateRequest(keys.id, { statusId: status("resolved"), resolution: "Keyboard replaced." }, as(kiran), { freeMove: true });
  await db.surveyResponse.create({ data: { requestId: keys.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 20 * DAY), sentAt: ago(20 * HOUR), respondedAt: ago(2 * HOUR), score: 2, comment: "It took four days for a keyboard, and I had to call three times." } });

  // ---- automations: on since last week, so the first run below has something to tell
  await saveSetting("portal", { ...(await getSetting("portal")), allowEscalate: true, escalateToManager: true, escalateTransfer: true });
  const since = ago(8 * DAY);
  for (const kind of AUTOMATION_KINDS.filter((k) => !["visit.late", "request.late", "request.repeat"].includes(k.key)))
    await db.automation.create({ data: { kind: kind.key, name: kind.title, params: kind.defaults, recipients: [...kind.defaultRecipients], isActive: true, activatedAt: since, createdById: admin.id, createdAt: since } });
  await raiseEscalation(gate.id, "Production has stopped and nobody told us when it will work.", as(anita));
  await raiseTechnicianEscalation(scans.id, "I need a decision to buy more storage today.", { userIds: [], groupId: "" }, as(meera));
  await passEscalationUp(scans.id, "This needs your approval for the cost.", as(rahul));
  await runDueAutomations();

  await db.session.deleteMany({});
  const mails = await db.automationRun.aggregate({ _sum: { mails: true } });
  console.log(`Demo desk ready: ${await db.site.count()} sites, ${kept.length} logins, ${number} contracts, ${await db.request.count()} requests, ${mails._sum.mails} mails from the automations.`);
  await db.$disconnect();
}

(process.argv[2] === "clear" ? clear() : fill()).then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
