// Phase 163: keeping the desk's people in step with Microsoft Entra ID, through Microsoft Graph
// with the sign-in app's credentials (application permission User.Read.All, and
// GroupMember.Read.All to limit the sync to one group). Accounts are matched as at sign-in: by the
// Entra object ID once linked, else once by the user name (UPN) equalling the desk email; the
// email attribute never decides. See docs/MICROSOFT-ENTRA-SIGN-IN.md, "Sync users".
// SEC-21: the same rule as at sign-in decides which accounts link by user name (entra-link-rule.ts).
// Phase 480: also their manager, office, address and missing departments. What a run would do is
// worked out in entra-plan.ts; this file reads Entra, writes the plan to the desk, and previews it.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { forgetGraphToken, GraphError, GraphThrottledError, graphEndpoints, graphToken } from "@/lib/mail/graph";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import type { SyncDetails } from "./entra-details";
import { byName, detailsOf, nameKey, newId, peopleAfter, planManagers, planSync, type DeskUser, type EntraManager, type EntraUser, type ManagerPlan, type SyncPlan } from "./entra-plan";
import { entraConfig } from "./entra-settings";
import { LINKED_MAIL } from "./entra-link-rule";
import { mailOwner } from "./owner-mail";
import { hasSetupRights } from "./setup-rights";
import { customerIdForEmail } from "@/lib/customers/service";

const TIMEOUT_MS = 30_000;
/** With managers, Graph sends 100 people a page however many are asked for. */
const MAX_PAGES = 5000;
const SELECT = "id,displayName,userPrincipalName,accountEnabled,userType,jobTitle,mobilePhone,businessPhones,employeeId,department,givenName,surname,mail,officeLocation,companyName,streetAddress,city,state,postalCode,country";
const WITH_MANAGER = "$expand=manager($select=id,displayName,accountEnabled)";

type Credentials = { tenant: string; clientId: string; secret: string };

/**
 * Every user of the tenant, or of one group (nested groups included), with their manager when
 * asked for. Graph does not give managers with a group's members ($expand does not go with the
 * advanced query a group needs, and may be ignored without a word), so for a group they are read
 * from the list of users and put beside the members.
 */
export async function fetchEntraUsers(c: Credentials, groupId: string | null, managers = false): Promise<EntraUser[]> {
  if (!groupId) return readPages<EntraUser>(c, `/users?$select=${SELECT}&$top=999${managers ? `&${WITH_MANAGER}` : ""}`);
  const members = await readPages<EntraUser>(c, `/groups/${encodeURIComponent(groupId)}/transitiveMembers/microsoft.graph.user?$select=${SELECT}&$top=999&$count=true`, true);
  if (!managers) return members;
  const all = await readPages<{ id: string; manager?: EntraManager | null }>(c, `/users?$select=id&$top=999&${WITH_MANAGER}`);
  const managerOf = new Map(all.map((u) => [u.id.toLowerCase(), u.manager ?? null]));
  return members.map((m) => ({ ...m, manager: managerOf.get(m.id.toLowerCase()) }));
}

/** One list from Microsoft Graph, page by page. `group`: a group's members. */
async function readPages<T>(c: Credentials, path: string, group = false): Promise<T[]> {
  const conn = { tenant: c.tenant, clientId: c.clientId, secret: c.secret, mailbox: "", cloud: "global" as const };
  const token = await graphToken(conn);
  const graph = graphEndpoints().graph;
  let url: string | null = `${graph}/v1.0${path}`;
  const rows: T[] = [];
  for (let page = 0; url; page++) {
    if (page > MAX_PAGES) throw new GraphError(`Microsoft Graph kept returning pages; stopped after ${MAX_PAGES}.`);
    // Only follow next links Graph gives on its own address.
    if (!url.startsWith(`${graph}/`)) throw new GraphError("Microsoft Graph sent a next page on another address.");
    let res: Response;
    try {
      // The group's OData cast needs the advanced query headers.
      res = await fetch(url, { headers: { authorization: `Bearer ${token}`, ...(group ? { ConsistencyLevel: "eventual" } : {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new GraphError(`Microsoft Graph could not be reached (${err instanceof Error ? err.message : String(err)}).`);
    }
    if (res.status === 429) throw new GraphThrottledError("Microsoft Graph asked to slow down; the sync runs again later.");
    const body = (await res.json().catch(() => ({}))) as { value?: T[]; "@odata.nextLink"?: string; error?: { code?: string; message?: string } };
    if (!res.ok) {
      // The kept token may predate the permissions or their consent: the next run asks for a new one.
      if (res.status === 401 || res.status === 403) forgetGraphToken(conn);
      const why = body.error?.message ?? body.error?.code ?? `HTTP ${res.status}`;
      const hint = res.status === 403 ? " Grant the app the application permission User.Read.All (and GroupMember.Read.All for a group), with admin consent." : res.status === 404 && group ? " Check the group's object ID." : "";
      throw new GraphError(`Microsoft Graph refused the request: ${why}.${hint}`, res.status);
    }
    rows.push(...(body.value ?? []));
    url = body["@odata.nextLink"] ?? null;
  }
  return rows;
}

async function deskUsers(): Promise<DeskUser[]> {
  const rows = await db.user.findMany({
    select: {
      id: true,
      email: true,
      entraOid: true,
      userType: true,
      name: true,
      isActive: true,
      firstName: true,
      lastName: true,
      jobTitle: true,
      phone: true,
      mobile: true,
      employeeId: true,
      officeLocation: true,
      company: true,
      streetAddress: true,
      city: true,
      state: true,
      postalCode: true,
      country: true,
      otherEmail: true,
      departmentId: true,
      siteId: true,
      reportingToId: true,
      roles: { select: { role: { select: { permissions: { select: { module: true, action: true, scope: true } } } } } },
    },
  });
  return rows.map(({ roles, ...u }) => ({ ...u, admin: hasSetupRights(roles.flatMap((r) => r.role.permissions)) }));
}

type Switches = SettingValue<"entraSync">;

/** Everything a sync needs, read before anything is written: Entra, then the desk. */
async function readBoth(config: Credentials, settings: Switches) {
  const entra = await fetchEntraUsers(config, settings.groupId || null, settings.managers);
  const [desk, departments, sites, state, { passwordSignIn }] = await Promise.all([
    deskUsers(),
    db.department.findMany({ select: { id: true, name: true } }),
    db.site.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    getSetting("entraSyncState"),
    getSetting("entraSignIn"),
  ]);
  const plan = (known: { id: string; name: string }[]) => planSync(entra, desk, byName(known), { ...settings, passwordSignIn }, new Set(state.missing), byName(sites));
  return { entra, desk, departments, plan };
}

/** Makes the departments Entra names and the desk lacks, without a site; the names made. */
async function makeDepartments(names: string[], by: { actorId: string | null }) {
  return db.$transaction(async (tx) => {
    // One run at a time: two would each make the same department, and the desk could tell neither apart.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(480480)`;
    const known = new Set((await tx.department.findMany({ select: { name: true } })).map((d) => nameKey(d.name)));
    const made: string[] = [];
    for (const name of names) {
      if (known.has(nameKey(name))) continue;
      const d = await tx.department.create({ data: { name } });
      await audit({ ...actor(by), action: "create", entityType: "Department", entityId: d.id, changes: { name, by: "sync" } }, tx);
      made.push(name);
    }
    return made;
  });
}

const actor = (by: { actorId: string | null }) => ({ actorId: by.actorId, actorType: by.actorId ? ("user" as const) : ("system" as const) });

export type SyncResult = { created: number; linked: number; updated: number; managers: number; departmentsMade: number; turnedOff: number; kept: number; conflicts: number; skipped: number; fetched: number; note: string | null };

/** Fetches, plans and applies one sync; records its outcome (Setup shows the last one). */
export async function runEntraSync(by: { actorId: string | null } = { actorId: null }): Promise<SyncResult | { notRun: string }> {
  const settings = await getSetting("entraSync");
  const record = (state: SettingValue<"entraSyncState">) => saveSetting("entraSyncState", state);
  let config: Awaited<ReturnType<typeof entraConfig>> = null;
  try {
    config = await entraConfig({ evenWhenOff: true });
  } catch (err) {
    await record({ at: new Date().toISOString(), ok: false, error: `The client secret cannot be opened: ${(err as Error).message}`, result: null, missing: (await getSetting("entraSyncState")).missing });
    return { notRun: "secret" };
  }
  if (!config) return { notRun: "not set up" };
  try {
    const read = await readBoth(config, settings);
    let plan = read.plan(read.departments);
    let made: string[] = [];
    if (settings.createDepartments && plan.unknownDepartments.length) {
      made = await makeDepartments(plan.unknownDepartments.map((d) => d.name), by);
      plan = read.plan(await db.department.findMany({ select: { id: true, name: true } }));
    }
    const requester = await db.role.findUnique({ where: { name: "Requester" }, select: { id: true } });
    let created = 0;
    for (const c of plan.create) {
      // Created between the fetch and now (a sign-in): leave it to the next sync.
      if (await db.user.findFirst({ where: { OR: [{ email: c.email }, { entraOid: c.entra.id.toLowerCase() }] }, select: { id: true } })) continue;
      await db.user.create({ data: { ...c.profile, email: c.email, name: c.profile.name ?? c.email, userType: "REQUESTER", customerId: await customerIdForEmail(db, c.email), entraOid: c.entra.id.toLowerCase(), ...(requester ? { roles: { create: { roleId: requester.id } } } : {}) } });
      created++;
    }
    for (const l of plan.link) {
      // Only while still unlinked: a sign-in since the fetch may have linked it.
      const { count } = await db.user.updateMany({ where: { id: l.userId, entraOid: null }, data: { entraOid: l.oid } });
      if (count !== 1 || !l.technician) continue;
      // SEC-21: a technician linked by user name is told (requesters are not: the first sync links many).
      await audit({ ...actor(by), action: "user.entra_linked", entityType: "User", entityId: l.userId, changes: { entraOid: l.oid, by: "sync" } });
      await mailOwner(l.userId, LINKED_MAIL.subject, LINKED_MAIL.paragraphs("by the nightly user sync"));
    }
    for (const u of plan.update) await db.user.update({ where: { id: u.userId }, data: u.changes });
    for (const t of plan.turnOff) {
      await db.$transaction([db.user.update({ where: { id: t.userId }, data: { isActive: false } }), db.session.deleteMany({ where: { userId: t.userId } })]);
      await audit({ ...actor(by), action: "user.entra_turned_off", entityType: "User", entityId: t.userId, changes: { reason: t.why === "disabled" ? "Disabled in Entra" : "No longer in Entra (or the group)" } });
    }
    // Phase 480: managers last, when everyone is added, linked and turned off.
    const people = await db.user.findMany({ select: { id: true, entraOid: true, reportingToId: true, userType: true, isActive: true } });
    const managers: ManagerPlan = settings.managers ? planManagers(read.entra, people) : { set: [], has: 0, left: [] };
    for (const m of managers.set) await setManager(m, by);
    const details = detailsOf(plan, managers, people, settings, made);
    const result: SyncResult = { created, linked: plan.link.length, updated: plan.update.length, managers: managers.set.length, departmentsMade: made.length, turnedOff: plan.turnOff.length, kept: plan.kept.length, conflicts: plan.conflicts.length, skipped: plan.skipped, fetched: read.entra.length, note: plan.note };
    await record({ at: new Date().toISOString(), ok: true, error: null, missing: settings.turnOffLeavers ? plan.missing : [], result: { ...result, conflictEmails: plan.conflicts.slice(0, 20).map((c) => c.email), missingNow: plan.missing.length, details } });
    await audit({ ...actor(by), action: "entra.sync", entityType: "Setting.entraSync", changes: result });
    return result;
  } catch (err) {
    // A failed run neither confirms nor forgets anyone missing.
    await record({ at: new Date().toISOString(), ok: false, error: String((err as Error).message ?? err).slice(0, 500), result: null, missing: (await getSetting("entraSyncState")).missing });
    throw err;
  }
}

/** Sets who someone reports to, unless it was changed by hand since the run read it. */
async function setManager(m: ManagerPlan["set"][number], by: { actorId: string | null }) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({ where: { id: m.id, reportingToId: m.was }, data: { reportingToId: m.managerId } });
    if (count) await audit({ ...actor(by), action: "user.entra_manager", entityType: "User", entityId: m.id, changes: { reportingToId: m.managerId, was: m.was, by: "sync" } }, tx);
  });
}

export type SyncPreview = { settings: Switches; created: number; linked: number; updated: number; turnedOff: number; fetched: number; skipped: number; conflicts: number; note: string | null; details: SyncDetails; /** The people about to be added, by the id the details name them by. */ names: Record<string, string> };

/**
 * What the next sync would do, with managers, missing departments and sites counted whether their
 * switches are on or not; with `adding`, the people without a desk account too. Reads only: not even
 * the last run's outcome changes.
 */
export async function previewEntraSync({ adding = false }: { adding?: boolean } = {}): Promise<SyncPreview | { notRun: string }> {
  const settings = await getSetting("entraSync");
  const config = await entraConfig({ evenWhenOff: true });
  if (!config) return { notRun: "not set up" };
  const read = await readBoth(config, { ...settings, createUsers: settings.createUsers || adding, managers: true, sites: true });
  return { settings, ...previewOf(read, settings) };
}

export function previewOf(read: { entra: EntraUser[]; desk: DeskUser[]; departments: { id: string; name: string }[]; plan: (known: { id: string; name: string }[]) => SyncPlan }, on: { managers: boolean; createDepartments: boolean; sites: boolean }): Omit<SyncPreview, "settings"> {
  const made = read.plan(read.departments).unknownDepartments.map((d) => d.name);
  const plan = read.plan([...read.departments, ...made.map((name) => ({ id: `new:${nameKey(name)}`, name }))]);
  const people = peopleAfter(read.desk, plan);
  const details = detailsOf(plan, planManagers(read.entra, people), people, on, made);
  return { created: plan.create.length, linked: plan.link.length, updated: plan.update.length, turnedOff: plan.turnOff.length, fetched: read.entra.length, skipped: plan.skipped, conflicts: plan.conflicts.length, note: plan.note, details, names: Object.fromEntries(plan.create.map((c) => [newId(c.entra.id), c.profile.name ?? c.email])) };
}

/** The worker's daily run: only when Setup turned the daily sync on. */
export async function dailyEntraSync() {
  if (!(await getSetting("entraSync")).daily) return { notRun: "off" };
  return runEntraSync();
}
