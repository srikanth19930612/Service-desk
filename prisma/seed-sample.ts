// Sample data, like the reference's trial: people, requests in every state with
// conversations, problems, changes, releases, projects, assets, CIs, orders and contracts.
//   npm run db:seed:sample        (after npm run db:seed)
// Everything goes through the normal services, so history, SLAs and counters are real. The
// ids are kept in the "sampleData" setting so Setup > "Remove sample data" can take it all
// out again. Running it twice does nothing.
import "dotenv/config";
import { db } from "../src/lib/db";
import { createAsset } from "../src/lib/assets/service";
import { createChange } from "../src/lib/changes/service";
import { addRelationship, saveCi } from "../src/lib/cmdb/service";
import { saveContract } from "../src/lib/contracts/service";
import { createProblem } from "../src/lib/problems/service";
import { addMilestone } from "../src/lib/projects/milestones";
import { saveProject, saveTask as saveProjectTask } from "../src/lib/projects/service";
import { savePurchase } from "../src/lib/purchases/service";
import { createRelease } from "../src/lib/releases/service";
import { addComment, createRequest, updateRequest } from "../src/lib/requests/service";
import { addWorklog, saveTask as saveRequestTask } from "../src/lib/requests/service-extras";
import { getSetting, saveSetting } from "../src/lib/settings";

const MAIL = "@sample.svntech.local";
const daysAgo = (n: number, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const inDays = (n: number) => daysAgo(-n);

type Ids = Record<string, string[]>;
const ids: Ids = {};
const keep = (model: string, id: string) => (ids[model] ??= []).push(id);

async function byName<T extends { id: string; name: string }>(rows: T[], name: string, what: string) {
  const row = rows.find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? rows[0];
  if (!row) throw new Error(`No ${what} in the database: run "npm run db:seed" first.`);
  return row;
}

async function main() {
  const existing = await getSetting("sampleData");
  if (existing.loadedAt) {
    console.log(`Sample data is already loaded (${existing.loadedAt}). Remove it under Setup first.`);
    return;
  }

  // ---- lookups the base seed created
  const [statuses, priorities, impacts, urgencies, modes, categories, groups, departments, sites, roles, templates, products, states, vendors, software, contractTypes, ciTypes, relTypes, changeTypes, projectTypes, worklogTypes, closureCodes] =
    await Promise.all([
      db.status.findMany(),
      db.priority.findMany(),
      db.impact.findMany(),
      db.urgency.findMany(),
      db.mode.findMany(),
      db.category.findMany({ include: { subCategories: { include: { items: true } } } }),
      db.technicianGroup.findMany(),
      db.department.findMany(),
      db.site.findMany(),
      db.role.findMany(),
      db.requestTemplate.findMany(),
      db.product.findMany(),
      db.assetState.findMany(),
      db.vendor.findMany(),
      db.software.findMany(),
      db.contractType.findMany(),
      db.ciType.findMany(),
      db.relationshipType.findMany(),
      db.changeType.findMany(),
      db.projectType.findMany(),
      db.worklogType.findMany(),
      db.closureCode.findMany(),
    ]);
  const status = (key: string) => statuses.find((s) => s.systemKey === key)!.id;
  const priority = async (n: string) => (await byName(priorities, n, "priority")).id;
  const impact = async (n: string) => (await byName(impacts, n, "impact")).id;
  const urgency = async (n: string) => (await byName(urgencies, n, "urgency")).id;
  const mode = async (key: string) => (modes.find((m) => m.systemKey === key) ?? modes[0])?.id;
  const cat = async (n: string) => {
    const c = await byName(categories, n, "category");
    return { categoryId: c.id, subCategoryId: c.subCategories[0]?.id ?? null };
  };
  const group = async (n: string) => (await byName(groups, n, "technician group")).id;
  const dept = async (n: string) => (await byName(departments, n, "department")).id;
  const site = sites[0];
  const techRole = await byName(roles, "Technician", "role");
  const template = (n: string) => templates.find((t) => t.name === n)?.id ?? null;
  const state = async (n: string) => (await byName(states, n, "asset state")).id;
  const vendor = vendors[0];
  const wlType = worklogTypes[0]?.id ?? null;
  const closure = (n: string) => closureCodes.find((c) => c.name === n)?.id ?? closureCodes[0]?.id ?? null;

  // ---- people
  const techs = [
    { name: "Priya Nair", email: `priya.nair${MAIL}`, jobTitle: "Service desk analyst", group: "Service Desk", dept: "IT" },
    { name: "Rahul Mehta", email: `rahul.mehta${MAIL}`, jobTitle: "Network engineer", group: "Network", dept: "IT" },
    { name: "Anita Desai", email: `anita.desai${MAIL}`, jobTitle: "Applications analyst", group: "Applications", dept: "IT" },
    { name: "Vikram Rao", email: `vikram.rao${MAIL}`, jobTitle: "Infrastructure engineer", group: "Hardware", dept: "IT" },
  ];
  const reqs = [
    { name: "Arjun Kumar", email: `arjun.kumar${MAIL}`, jobTitle: "Accounts executive", dept: "Finance", phone: "+91 80 4000 1101" },
    { name: "Meera Iyer", email: `meera.iyer${MAIL}`, jobTitle: "HR partner", dept: "Human Resources", phone: "+91 80 4000 1102" },
    { name: "Suresh Babu", email: `suresh.babu${MAIL}`, jobTitle: "Sales manager", dept: "Operations", phone: "+91 80 4000 1103" },
    { name: "Kavya Reddy", email: `kavya.reddy${MAIL}`, jobTitle: "Marketing lead", dept: "Operations", phone: "+91 80 4000 1104" },
    { name: "Nikhil Shah", email: `nikhil.shah${MAIL}`, jobTitle: "Software engineer", dept: "IT", phone: "+91 80 4000 1105" },
    { name: "Pooja Menon", email: `pooja.menon${MAIL}`, jobTitle: "Operations analyst", dept: "Operations", phone: "+91 80 4000 1106" },
    { name: "Rohan Verma", email: `rohan.verma${MAIL}`, jobTitle: "Payroll specialist", dept: "Finance", phone: "+91 80 4000 1107" },
    { name: "Lakshmi Pillai", email: `lakshmi.pillai${MAIL}`, jobTitle: "Recruiter", dept: "Human Resources", phone: "+91 80 4000 1108" },
  ];
  const T: Record<string, { id: string; name: string }> = {};
  for (const t of techs) {
    const u = await db.user.create({
      data: {
        name: t.name,
        email: t.email,
        jobTitle: t.jobTitle,
        userType: "TECHNICIAN",
        loginEnabled: false,
        departmentId: await dept(t.dept),
        siteId: site?.id,
        roles: { create: [{ roleId: techRole.id }] },
        technicianGroups: { create: [{ groupId: await group(t.group) }] },
      },
    });
    T[t.name] = u;
    keep("user", u.id);
  }
  const R: Record<string, { id: string; name: string }> = {};
  for (const r of reqs) {
    const u = await db.user.create({
      data: { name: r.name, email: r.email, jobTitle: r.jobTitle, phone: r.phone, userType: "REQUESTER", loginEnabled: false, departmentId: await dept(r.dept), siteId: site?.id },
    });
    R[r.name] = u;
    keep("user", u.id);
  }
  // The first requester is a VIP who may also read their direct reports' requests.
  await db.user.update({ where: { id: R[reqs[0].name].id }, data: { isVip: true, seesReporteeRequests: true } });
  // One shape every service accepts (the project service wants a non-null id).
  const actor = (u: { id: string; name: string }) => ({ id: u.id, name: u.name, type: "user" as const });
  const priya = actor(T["Priya Nair"]);
  const rahul = actor(T["Rahul Mehta"]);
  const anita = actor(T["Anita Desai"]);
  const vikram = actor(T["Vikram Rao"]);

  // ---- requests
  type Req = {
    kind: "INCIDENT" | "SERVICE_REQUEST";
    subject: string;
    description: string;
    by: string;
    tech?: ReturnType<typeof actor>;
    group: string;
    priority: string;
    category: string;
    mode: string;
    template?: string;
    age: number;
    status?: "in_progress" | "on_hold" | "resolved" | "closed";
    reply?: string;
    note?: string;
    minutes?: number;
    task?: string;
    resolution?: string;
  };
  const requests: Req[] = [
    { kind: "INCIDENT", subject: "Laptop will not turn on after the update", description: "Since this morning's update my laptop shows a black screen with a blinking cursor. I have a client call at 2 pm.", by: "Arjun Kumar", tech: vikram, group: "Hardware", priority: "High", category: "Hardware", mode: "phone", age: 0, status: "in_progress", note: "Boot loader damaged by the firmware update. Reimaging from the standard image.", minutes: 45 },
    { kind: "INCIDENT", subject: "Cannot connect to the office Wi-Fi on the 3rd floor", description: "The SVNT-Staff network keeps asking for the password and then drops. Other people near me have the same problem.", by: "Meera Iyer", tech: rahul, group: "Network", priority: "High", category: "Network", mode: "portal", age: 0, reply: "Thanks Meera. We can see the access point on the 3rd floor restarting; an engineer is on the way.", minutes: 30, task: "Replace access point AP-3F-02" },
    { kind: "INCIDENT", subject: "Outlook shows 'disconnected' and no new mail arrives", description: "Outlook has said disconnected since 9:15. Webmail works.", by: "Suresh Babu", tech: anita, group: "Applications", priority: "Medium", category: "Email", mode: "email", age: 1, status: "resolved", resolution: "Rebuilt the Outlook profile; the cached credentials were stale after the password change.", minutes: 25 },
    { kind: "INCIDENT", subject: "Printer on the 2nd floor jams every second page", description: "The HP in the finance corner jams on duplex jobs.", by: "Rohan Verma", tech: vikram, group: "Hardware", priority: "Low", category: "Hardware", mode: "portal", age: 2, status: "on_hold", note: "Waiting for the duplex unit from the supplier; ETA Thursday." },
    { kind: "SERVICE_REQUEST", subject: "New laptop for a new starter in Marketing", description: "Starting Monday: Divya Kapoor, Marketing. Standard business laptop with the office suite.", by: "Kavya Reddy", tech: vikram, group: "Hardware", priority: "Medium", category: "Hardware", mode: "portal", template: "New laptop", age: 3, task: "Image laptop and enrol in management" },
    { kind: "SERVICE_REQUEST", subject: "Access to the finance reporting application", description: "I need read access to the monthly close reports.", by: "Lakshmi Pillai", tech: anita, group: "Applications", priority: "Medium", category: "Accounts", mode: "portal", template: "Access to an application", age: 3, status: "closed", resolution: "Added to the Finance Readers group.", minutes: 10 },
    { kind: "INCIDENT", subject: "VPN disconnects every 10 minutes from home", description: "Working from home today; the VPN drops every few minutes and reconnects.", by: "Nikhil Shah", tech: rahul, group: "Network", priority: "Medium", category: "Network", mode: "chat", age: 4, reply: "Could you send us the VPN client log from today? Settings > Diagnostics > Export.", minutes: 20 },
    { kind: "INCIDENT", subject: "Shared drive F: is read-only for the Operations team", description: "Nobody in Operations can save to F:\\Ops since yesterday evening.", by: "Pooja Menon", tech: vikram, group: "Hardware", priority: "Critical", category: "Network", mode: "phone", age: 1, status: "resolved", resolution: "The file server volume had filled up; cleared old snapshots and extended the volume.", minutes: 90 },
    { kind: "SERVICE_REQUEST", subject: "Install the design suite on my workstation", description: "I need the design suite for the product brochures.", by: "Kavya Reddy", tech: anita, group: "Applications", priority: "Low", category: "Software", mode: "portal", template: "Install software", age: 5 },
    { kind: "INCIDENT", subject: "Desk phone has no dial tone", description: "Extension 2217 is dead since the move.", by: "Suresh Babu", tech: rahul, group: "Network", priority: "Medium", category: "Telephony", mode: "walk_in", age: 6, status: "closed", resolution: "Patched the new desk's port and re-registered the phone.", minutes: 35 },
    { kind: "INCIDENT", subject: "Password reset for the payroll portal", description: "Locked out of the payroll portal after three attempts.", by: "Rohan Verma", tech: priya, group: "Service Desk", priority: "Medium", category: "Accounts", mode: "phone", age: 7, status: "closed", resolution: "Unlocked the account and reset the password over the phone after identity check.", minutes: 10 },
    { kind: "SERVICE_REQUEST", subject: "New starter accounts for two interns", description: "Two interns join the HR team next week; they need email, chat and the HR portal.", by: "Meera Iyer", tech: priya, group: "Service Desk", priority: "Medium", category: "Accounts", mode: "portal", template: "New starter accounts", age: 8, task: "Create accounts and add to HR groups" },
    { kind: "INCIDENT", subject: "Monitor flickers when the laptop is docked", description: "The external monitor flickers every few seconds on the dock.", by: "Nikhil Shah", tech: vikram, group: "Hardware", priority: "Low", category: "Hardware", mode: "portal", age: 9, status: "on_hold", note: "Replacement dock ordered (PO raised)." },
    { kind: "INCIDENT", subject: "Spreadsheet macros blocked after the office suite update", description: "Our month-end workbook's macros are blocked with a security warning.", by: "Arjun Kumar", tech: anita, group: "Applications", priority: "High", category: "Software", mode: "email", age: 10, status: "resolved", resolution: "Signed the macro with the company certificate and added the share to trusted locations.", minutes: 40 },
    { kind: "SERVICE_REQUEST", subject: "Guest Wi-Fi for the customer workshop on Friday", description: "About 20 guests in the main meeting room on Friday.", by: "Suresh Babu", tech: rahul, group: "Network", priority: "Medium", category: "Network", mode: "portal", age: 11, status: "closed", resolution: "Created a one-day guest network and sent the access card to Suresh.", minutes: 15 },
    { kind: "INCIDENT", subject: "CRM is very slow to open records", description: "Opening a customer record takes 20-30 seconds since Monday.", by: "Kavya Reddy", tech: anita, group: "Applications", priority: "High", category: "Software", mode: "portal", age: 2, note: "Linked to the problem about the CRM database; applying the vendor's index fix tonight." },
    { kind: "INCIDENT", subject: "Email bounces from external senders", description: "Customers say mail to me bounces with 'mailbox full'.", by: "Pooja Menon", tech: priya, group: "Service Desk", priority: "Medium", category: "Email", mode: "email", age: 12, status: "closed", resolution: "Archived mail older than two years and raised the mailbox limit.", minutes: 20 },
    { kind: "SERVICE_REQUEST", subject: "Additional 16 GB memory for my workstation", description: "Builds are slow; please add memory to the developer laptop.", by: "Nikhil Shah", tech: vikram, group: "Hardware", priority: "Low", category: "Hardware", mode: "portal", age: 13, status: "closed", resolution: "Installed a 16 GB module.", minutes: 20 },
    { kind: "INCIDENT", subject: "Cannot log in to the HR portal", description: "The HR portal says my account is disabled.", by: "Lakshmi Pillai", tech: priya, group: "Service Desk", priority: "Medium", category: "Accounts", mode: "portal", age: 14, status: "closed", resolution: "The account had expired with the contract end date; extended it.", minutes: 10 },
    { kind: "INCIDENT", subject: "Projector in the boardroom shows no signal", description: "The boardroom projector shows 'no signal' with the wireless dongle.", by: "Suresh Babu", group: "Hardware", priority: "Medium", category: "Hardware", mode: "walk_in", age: 0 },
    { kind: "SERVICE_REQUEST", subject: "Company smartphone for the field sales role", description: "Please provide a company phone with the sales app installed.", by: "Suresh Babu", group: "Hardware", priority: "Medium", category: "Hardware", mode: "portal", age: 1 },
    { kind: "INCIDENT", subject: "Calendar invitations arrive an hour late", description: "Invitations from colleagues show up with a one-hour offset since the clocks changed.", by: "Meera Iyer", group: "Applications", priority: "Low", category: "Email", mode: "email", age: 1 },
    { kind: "INCIDENT", subject: "Badge reader on the car-park door is not responding", description: "The reader's light is off; the door has to be opened by security.", by: "Pooja Menon", group: "Hardware", priority: "High", category: "Hardware", mode: "phone", age: 0 },
    { kind: "SERVICE_REQUEST", subject: "Export of last quarter's ticket statistics", description: "Management asks for the number of requests per department for last quarter.", by: "Arjun Kumar", group: "Service Desk", priority: "Low", category: "Software", mode: "portal", age: 2 },
  ];
  const created: { id: string; number: number; subject: string }[] = [];
  for (const r of requests) {
    const who = R[r.by];
    const c = await cat(r.category);
    const req = await createRequest(
      {
        kind: r.kind,
        subject: r.subject,
        description: r.description,
        requesterId: who.id,
        technicianId: r.tech?.id ?? null,
        groupId: await group(r.group),
        priorityId: await priority(r.priority),
        impactId: await impact(r.priority === "Critical" ? "Organization" : r.priority === "High" ? "Department" : "Individual"),
        urgencyId: await urgency(r.priority === "Critical" ? "Urgent" : r.priority),
        modeId: await mode(r.mode),
        templateId: r.template ? template(r.template) : null,
        categoryId: c.categoryId,
        subCategoryId: c.subCategoryId,
        siteId: site?.id ?? null,
      },
      r.tech ?? priya,
      { source: r.mode === "portal" ? "portal" : r.mode === "email" ? "email" : "console" },
    );
    keep("request", req.id);
    created.push({ id: req.id, number: req.number, subject: req.subject });
    const by = r.tech ?? priya;
    if (r.reply) await addComment(req.id, { kind: "REPLY", body: r.reply }, by);
    if (r.note) await addComment(req.id, { kind: "NOTE", body: r.note }, by);
    if (r.minutes) await addWorklog(req.id, { minutes: r.minutes, description: "Diagnosis and fix", worklogTypeId: wlType }, by);
    if (r.task) await saveRequestTask(req.id, null, { title: r.task, ownerId: by.id, dueAt: inDays(2) }, by);
    if (r.status === "in_progress") await updateRequest(req.id, { statusId: status("in_progress") }, by, { freeMove: true });
    if (r.status === "on_hold") await updateRequest(req.id, { statusId: status("on_hold") }, by, { reason: "Waiting for parts", freeMove: true });
    if (r.status === "resolved" || r.status === "closed") {
      await updateRequest(req.id, { statusId: status("resolved"), resolution: r.resolution ?? "Done." }, by, { freeMove: true });
      if (r.status === "closed") await updateRequest(req.id, { statusId: status("closed"), closureCodeId: closure("Fixed") }, by, { freeMove: true });
    }
    // Spread the records over the last two weeks.
    const createdAt = daysAgo(r.age, 9 + (r.age % 6));
    await db.request.update({ where: { id: req.id }, data: { createdAt, lastActivityAt: daysAgo(Math.max(0, r.age - 1), 15), ...(r.status === "resolved" || r.status === "closed" ? { resolvedAt: daysAgo(Math.max(0, r.age - 1), 16) } : {}), ...(r.status === "closed" ? { closedAt: daysAgo(Math.max(0, r.age - 1), 17) } : {}) } });
  }

  // ---- problems
  const crm = await createProblem(
    { title: "CRM record pages load slowly for everyone", description: "Several incidents report 20-30 second loads since the CRM upgrade.", reportedById: R["Kavya Reddy"].id, technicianId: anita.id, groupId: await group("Applications"), priorityId: await priority("High"), impactId: await impact("Organization"), urgencyId: await urgency("High"), ...(await cat("Software")), symptoms: "Record pages take 20-30 s; list views are fine.", rootCause: "The upgrade dropped a database index on the account table.", workaround: "Open records from the global search instead of the list.", dueAt: inDays(3) },
    anita,
  );
  keep("problem", crm.id);
  const wifi = await createProblem(
    { title: "3rd floor Wi-Fi drops at the start of each hour", description: "Users on the 3rd floor lose Wi-Fi for a minute at xx:00.", reportedById: R["Meera Iyer"].id, technicianId: rahul.id, groupId: await group("Network"), priorityId: await priority("Medium"), impactId: await impact("Department"), urgencyId: await urgency("Medium"), ...(await cat("Network")), symptoms: "Disconnects at the top of the hour.", knownError: true, workaround: "Use the SVNT-Guest network until fixed.", dueAt: inDays(7) },
    rahul,
  );
  keep("problem", wifi.id);
  const macro = await createProblem(
    { title: "Office suite update blocks signed macros", description: "Macros in finance workbooks are blocked after the October update.", reportedById: R["Arjun Kumar"].id, technicianId: anita.id, groupId: await group("Applications"), priorityId: await priority("Medium"), ...(await cat("Software")), status: "RESOLVED", rootCause: "The October update tightened the macro security policy; the company signing certificate was not in the trusted publishers list.", resolution: "Trust the company signing certificate through policy." } as never,
    anita,
  );
  keep("problem", macro.id);

  // ---- changes
  const changeType = (n: string) => changeTypes.find((t) => t.name === n)?.id ?? changeTypes[0]?.id ?? null;
  const changes = [
    { title: "Rebuild the CRM database indexes", description: "Recreate the indexes dropped by the CRM upgrade, out of hours.", type: "Standard", requester: anita, owner: anita, impl: anita, start: inDays(1), end: inDays(1), risk: "Low", notes: "Rollback: restore the index definitions from the pre-upgrade script." },
    { title: "Replace the 3rd floor access points", description: "Swap the three aging access points on the 3rd floor for the new model.", type: "Minor", requester: rahul, owner: rahul, impl: rahul, start: inDays(5), end: inDays(5), risk: "Low", notes: "Rollback: refit the old access points (kept for two weeks)." },
    { title: "Upgrade the file server to the new storage array", description: "Move the F: and G: shares to the new storage array; two hours of downtime on Saturday.", type: "Major", requester: vikram, owner: vikram, impl: vikram, start: inDays(9), end: inDays(9), risk: "Medium", notes: "Rollback: point the shares back at the old array; data is synchronised both ways until sign-off." },
    { title: "Emergency firewall rule for the payment gateway outage", description: "Allow the new payment gateway address range after the provider's change broke checkout.", type: "Emergency", requester: rahul, owner: rahul, impl: rahul, start: daysAgo(2), end: daysAgo(2), risk: "Medium", notes: "Rollback: remove the rule." },
  ];
  for (const c of changes) {
    const risks = await db.changeRisk.findMany();
    const ch = await createChange(
      {
        title: c.title,
        description: c.description,
        changeTypeId: changeType(c.type),
        priorityId: await priority(c.type === "Emergency" ? "Critical" : c.type === "Major" ? "High" : "Medium"),
        riskId: risks.find((r) => r.name === c.risk)?.id ?? risks[0]?.id ?? null,
        requesterId: c.requester.id,
        ownerId: c.owner.id,
        implementerId: c.impl.id,
        managerId: vikram.id,
        approverId: vikram.id,
        scheduledStart: c.start,
        scheduledEnd: new Date(c.end.getTime() + 2 * 3600_000),
        rolloutPlan: c.description,
        backoutPlan: c.notes,
        siteId: site?.id ?? null,
      },
      c.requester,
    );
    keep("change", ch.change.id);
  }

  // ---- releases
  const rel = await createRelease(
    { title: "CRM 12.4 and the index fix", description: "Vendor patch 12.4 bundled with the index rebuild.", typeId: (await db.releaseType.findFirst({ where: { name: "Major" } }))?.id ?? null, priorityId: await priority("High"), requesterId: anita.id, managerId: anita.id, engineerId: anita.id, reviewerId: vikram.id, scheduledStart: inDays(10), scheduledEnd: new Date(inDays(10).getTime() + 4 * 3600_000), rolloutPlan: "Patch the test instance, run the regression pack, then production on Saturday.", backoutPlan: "Snapshot restore." },
    anita,
  );
  keep("release", rel.id);
  const rel2 = await createRelease(
    { title: "Wi-Fi controller firmware 8.2", description: "Controller firmware with the hourly-drop fix.", typeId: (await db.releaseType.findFirst({ where: { name: "Minor" } }))?.id ?? null, priorityId: await priority("Medium"), requesterId: rahul.id, managerId: rahul.id, engineerId: rahul.id, scheduledStart: inDays(14), scheduledEnd: new Date(inDays(14).getTime() + 3 * 3600_000), rolloutPlan: "Upgrade the standby controller first, then fail over.", backoutPlan: "Fail back to the old controller." },
    rahul,
  );
  keep("release", rel2.id);

  // ---- projects
  const pType = (n: string) => projectTypes.find((t) => t.name === n)?.id ?? projectTypes[0]?.id ?? null;
  const p1 = await saveProject(null, { title: "Laptop refresh 2026", description: "Replace every laptop older than four years.", statusId: "pstatus_in_progress", typeId: pType("Rollout"), ownerId: vikram.id, startDate: daysAgo(20), endDate: inDays(70), estimatedHours: 320, code: "PRJ-REFRESH", priorityId: await priority("Medium"), requesterId: R["Arjun Kumar"].id, departmentId: await dept("IT"), siteId: site?.id ?? null, estimatedCost: 1250000 }, vikram);
  keep("project", p1.id);
  await addMilestone(p1.id, "Inventory and ordering", inDays(10), vikram);
  await addMilestone(p1.id, "Rollout by floor", inDays(60), vikram);
  const milestones = (await db.project.findUniqueOrThrow({ where: { id: p1.id }, include: { milestones: true } })).milestones;
  const m1 = milestones.find((m) => m.title === "Inventory and ordering")!;
  const m2 = milestones.find((m) => m.title === "Rollout by floor")!;
  await saveProjectTask(p1.id, null, { title: "Audit laptops older than four years", milestoneId: m1.id, ownerId: vikram.id, dueDate: inDays(5), percent: 60, estimatedHours: 16 }, vikram);
  await saveProjectTask(p1.id, null, { title: "Raise the purchase order", milestoneId: m1.id, ownerId: vikram.id, dueDate: inDays(10), percent: 0, estimatedHours: 4 }, vikram);
  await saveProjectTask(p1.id, null, { title: "Roll out the 2nd floor", milestoneId: m2.id, ownerId: priya.id, dueDate: inDays(40), percent: 0, estimatedHours: 40 }, vikram);
  const p2 = await saveProject(null, { title: "Move the CRM to the new database cluster", description: "Migrate the CRM database to the clustered platform with no data loss.", statusId: "pstatus_open", typeId: pType("Upgrade"), ownerId: anita.id, startDate: inDays(15), endDate: inDays(75), estimatedHours: 200, code: "PRJ-CRMDB", priorityId: await priority("High"), departmentId: await dept("IT"), siteId: site?.id ?? null, estimatedCost: 600000 }, anita);
  keep("project", p2.id);
  await addMilestone(p2.id, "Test migration", inDays(40), anita);

  // ---- assets
  const assetRows = [
    { name: "Arjun's laptop", product: "Standard business laptop 14-inch", user: "Arjun Kumar", serial: "SBL14-2023-0412", cost: 68000, age: 400 },
    { name: "Meera's laptop", product: "Standard business laptop 14-inch", user: "Meera Iyer", serial: "SBL14-2023-0418", cost: 68000, age: 380 },
    { name: "Suresh's laptop", product: "Standard business laptop 14-inch", user: "Suresh Babu", serial: "SBL14-2022-0901", cost: 65000, age: 800 },
    { name: "Kavya's laptop", product: "Developer laptop 16-inch", user: "Kavya Reddy", serial: "DL16-2024-0077", cost: 145000, age: 200 },
    { name: "Nikhil's laptop", product: "Developer laptop 16-inch", user: "Nikhil Shah", serial: "DL16-2024-0081", cost: 145000, age: 190 },
    { name: "Pooja's desktop", product: "Office desktop", user: "Pooja Menon", serial: "OD-2021-0310", cost: 52000, age: 1200 },
    { name: "Rohan's laptop", product: "Standard business laptop 14-inch", user: "Rohan Verma", serial: "SBL14-2023-0420", cost: 68000, age: 370 },
    { name: "Lakshmi's laptop", product: "Standard business laptop 14-inch", user: "Lakshmi Pillai", serial: "SBL14-2023-0431", cost: 68000, age: 350 },
    { name: "Spare laptop 01", product: "Standard business laptop 14-inch", serial: "SBL14-2025-0005", cost: 70000, age: 60, state: "In store" },
    { name: "Spare laptop 02", product: "Standard business laptop 14-inch", serial: "SBL14-2025-0006", cost: 70000, age: 60, state: "In store" },
    { name: "Finance corner printer", product: "Printer", serial: "PRN-FIN-02", cost: 42000, age: 900, state: "In repair" },
    { name: "Boardroom monitor", product: "27-inch monitor", serial: "MON27-0201", cost: 24000, age: 500 },
    { name: "File server FS-01", product: "Rack server 2U", serial: "RS2U-0001", cost: 420000, age: 1100, host: "fs-01", ip: "10.20.0.11" },
    { name: "CRM database server DB-01", product: "Rack server 2U", serial: "RS2U-0002", cost: 480000, age: 950, host: "db-01", ip: "10.20.0.12" },
    { name: "3rd floor switch SW-3F", product: "48-port access switch", serial: "SW48-3F-01", cost: 95000, age: 1500, host: "sw-3f-01", ip: "10.20.3.1" },
    { name: "Sales smartphone pool 01", product: "Company smartphone", serial: "PH-0101", cost: 32000, age: 300, state: "In store" },
  ];
  const A: Record<string, string> = {};
  for (const a of assetRows) {
    const productId = (products.find((p) => p.name === a.product) ?? products.find((p) => p.name.toLowerCase().includes(a.product.toLowerCase().split(" ")[0])) ?? products[0])?.id;
    const row = await createAsset(
      { name: a.name, productId: productId!, serialNumber: a.serial, stateId: a.state ? await state(a.state) : a.user ? await state("In use") : await state("In store"), userId: a.user ? R[a.user].id : null, siteId: site?.id ?? null, vendorId: vendor?.id ?? null, purchaseDate: daysAgo(a.age), purchaseCost: a.cost, usefulLifeMonths: 48, warrantyExpiry: daysAgo(a.age - 1095), hostname: a.host ?? null, ipAddress: a.ip ?? null },
      vikram,
    );
    A[a.name] = row.id;
    keep("asset", row.id);
  }
  for (const [sw, seats, key] of [["Office suite", 60, "OFF-2026-SVNT-0001"], ["Remote support tool", 10, "RST-10-SEAT-7781"]] as const) {
    const s = software.find((x) => x.name === sw);
    if (!s) continue;
    const lic = await db.softwareLicense.create({ data: { softwareId: s.id, name: `${sw} subscription`, licenseType: "SUBSCRIPTION", seats, licenseKey: key, purchaseDate: daysAgo(200), expiresAt: inDays(165), cost: seats * 4200, vendorId: vendor?.id ?? null } });
    keep("softwareLicense", lic.id);
  }

  // ---- CIs
  const ciType = (n: string) => ciTypes.find((t) => t.name === n)?.id ?? ciTypes[0]!.id;
  const ciRows = [
    { name: "CRM application", type: "Application", owner: anita.id, desc: "Customer relationship management, used by Sales and Marketing." },
    { name: "CRM database", type: "Database CI", owner: anita.id, desc: "Production database of the CRM." },
    { name: "DB-01", type: "Server CI", owner: vikram.id, desc: "Database server in the main rack." },
    { name: "FS-01", type: "Server CI", owner: vikram.id, desc: "File server for the departmental shares." },
    { name: "SW-3F", type: "Network device CI", owner: rahul.id, desc: "3rd floor access switch." },
    { name: "Sales and marketing service", type: "Business service", owner: anita.id, desc: "Everything the sales team needs to sell." },
  ];
  const C: Record<string, string> = {};
  for (const c of ciRows) {
    const ci = await saveCi(null, { name: c.name, ciTypeId: ciType(c.type), description: c.desc, ownerId: c.owner, siteId: site?.id ?? null }, vikram);
    C[c.name] = ci.id;
    keep("ci", ci.id);
  }
  const rel_ = (n: string) => relTypes.find((t) => t.name === n)?.id ?? relTypes[0]!.id;
  await addRelationship(C["CRM application"], C["CRM database"], rel_("depends on"), vikram);
  await addRelationship(C["CRM database"], C["DB-01"], rel_("runs on"), vikram);
  await addRelationship(C["Sales and marketing service"], C["CRM application"], rel_("depends on"), vikram);
  await addRelationship(C["DB-01"], C["SW-3F"], rel_("connects to"), vikram);
  await addRelationship(C["FS-01"], C["SW-3F"], rel_("connects to"), vikram);

  // ---- purchase orders
  const laptop = products.find((p) => p.name === "Standard business laptop 14-inch");
  const memory = products.find((p) => p.name === "16 GB memory module");
  const po1 = await savePurchase(null, { title: "Laptops for the refresh, batch 1", vendorId: vendor?.id ?? null, ownerId: vikram.id, siteId: site?.id ?? null, expectedAt: inDays(21), notes: "First ten laptops of the refresh project.", lines: [{ productId: laptop?.id ?? null, description: "Standard business laptop 14-inch", quantity: 10, unitPrice: 70000, taxRate: 18 }], discountPercent: 5, shippingCost: 2500, salesTaxPercent: 0, additionalTaxPercent: 0, costAdjustment: 0, terms: "Net 30", place: "Bengaluru", signingAuthority: "Head of IT" }, vikram);
  keep("purchaseOrder", po1.id);
  const po2 = await savePurchase(null, { title: "Replacement dock and memory", vendorId: vendor?.id ?? null, siteId: site?.id ?? null, expectedAt: inDays(7), notes: "Dock for Nikhil's monitor issue; memory for the build laptop.", lines: [{ productId: null, description: "USB-C docking station", quantity: 1, unitPrice: 18000, taxRate: 18 }, { productId: memory?.id ?? null, description: "16 GB memory module", quantity: 2, unitPrice: 6500, taxRate: 18 }], discountPercent: 0, shippingCost: 0, salesTaxPercent: 0, additionalTaxPercent: 0, costAdjustment: 0, terms: "Net 15", place: "Bengaluru", signingAuthority: "Head of IT" }, vikram);
  keep("purchaseOrder", po2.id);

  // ---- contracts
  const cType = (n: string) => contractTypes.find((t) => t.name === n)?.id ?? contractTypes[0]?.id ?? null;
  const ct1 = await saveContract(null, { name: "Server hardware support 2026", description: "Next-business-day on-site support for the rack servers.", contractTypeId: cType("Support and maintenance"), vendorId: vendor?.id ?? null, ownerId: vikram.id, startDate: daysAgo(300), endDate: inDays(65), value: 240000, notifyDaysBefore: 30, notifyUserIds: [vikram.id], supportDetails: "Phone 0800 000 0101, contract ref SVNT-HW-2026." }, vikram, { siteIds: site ? [site.id] : [] });
  keep("contract", ct1.id);
  const ct2 = await saveContract(null, { name: "Office suite subscription", description: "60 seats, renewed yearly.", contractTypeId: cType("Software subscription"), vendorId: vendor?.id ?? null, ownerId: anita.id, startDate: daysAgo(200), endDate: inDays(165), value: 252000, notifyDaysBefore: 45, notifyUserIds: [anita.id], emailsToNotify: ["licensing@vendor.example"], requestBeforeDays: 30, autoRenew: true, prolongationMonths: 12 }, anita);
  keep("contract", ct2.id);
  const ct3 = await saveContract(null, { name: "Printer fleet lease", description: "Lease of the six floor printers including consumables.", contractTypeId: cType("Lease"), vendorId: vendor?.id ?? null, ownerId: vikram.id, startDate: daysAgo(500), endDate: inDays(230), value: 180000, notifyDaysBefore: 60, notifyUserIds: [vikram.id] }, vikram);
  keep("contract", ct3.id);

  // ---- announcements
  const annTypes = await db.announcementType.findMany();
  for (const a of [
    { title: "Planned maintenance: file server move on Saturday", body: "The F: and G: shares will be unavailable on Saturday from 08:00 to 10:00 while they move to the new storage array.", days: 6, type: "Planned maintenance" },
    { title: "New self-service portal", body: "Raise requests, track them and read how-to articles at the help centre. Your existing tickets are already there.", days: 0, type: "News" },
  ]) {
    const typeId = (annTypes.find((t) => t.name === a.type) ?? annTypes[0])?.id ?? null;
    const row = await db.announcement.create({
      data: { title: a.title, body: a.body, startsAt: daysAgo(a.days === 0 ? 1 : 0), endsAt: inDays(14 + a.days), access: "PUBLIC", typeId, createdById: T["Priya Nair"].id } as never,
    });
    keep("announcement", row.id);
  }

  console.log(`Sample data loaded: ${Object.entries(ids).map(([k, v]) => `${v.length} ${k}`).join(", ")}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Whatever was created is recorded, so Setup > "Remove sample data" can take it out
    // even after a failed run.
    if (Object.keys(ids).length) await saveSetting("sampleData", { loadedAt: new Date().toISOString(), ids });
    await db.$disconnect();
  });
