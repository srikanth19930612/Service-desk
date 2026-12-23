// Phase 163: keeping the desk's people in step with Microsoft Entra ID, through Microsoft Graph
// with the sign-in app's credentials (application permission User.Read.All, and
// GroupMember.Read.All to limit the sync to one group). Accounts are matched as at sign-in: by the
// Entra object ID once linked, else once by the user name (UPN) equalling the desk email; the
// email attribute never decides. See docs/MICROSOFT-ENTRA-SIGN-IN.md, "Sync users".
// SEC-21: the same rule as at sign-in decides which accounts link by user name (entra-link-rule.ts).
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { forgetGraphToken, GraphError, GraphThrottledError, graphEndpoints, graphToken } from "@/lib/mail/graph";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { GUID } from "./entra";
import { entraConfig } from "./entra-settings";
import { LINKED_MAIL, linksByUserName, type PasswordSignIn } from "./entra-link-rule";
import { mailOwner } from "./owner-mail";
import { hasSetupRights } from "./setup-rights";
import { customerIdForEmail } from "@/lib/customers/service";

const TIMEOUT_MS = 30_000;
/** A sync never turns off more than this share of the linked accounts at once (a wrong group). */
const MAX_TURN_OFF_SHARE = 0.25;
const MAX_TURN_OFF_FLOOR = 5;

export type EntraUser = {
  id: string;
  displayName: string | null;
  userPrincipalName: string | null;
  accountEnabled: boolean | null;
  userType: string | null;
  jobTitle: string | null;
  mobilePhone: string | null;
  businessPhones: string[] | null;
  employeeId: string | null;
  department: string | null;
};

export type DeskUser = {
  id: string;
  email: string;
  entraOid: string | null;
  userType: "TECHNICIAN" | "REQUESTER";
  name: string;
  isActive: boolean;
  jobTitle: string | null;
  phone: string | null;
  mobile: string | null;
  employeeId: string | null;
  departmentId: string | null;
  /** Holds Setup rights: never turned off by a sync. */
  admin: boolean;
};

/** passwordSignIn: Setup > Sign in with Microsoft's rule; without it, as if passwords were for everyone. */
export type SyncOptions = { createUsers: boolean; updateProfiles: boolean; turnOffLeavers: boolean; passwordSignIn?: PasswordSignIn };
type Profile = { name?: string; jobTitle?: string | null; phone?: string | null; mobile?: string | null; employeeId?: string | null; departmentId?: string | null };

export type SyncPlan = {
  create: { entra: EntraUser; email: string; profile: Profile }[];
  link: { userId: string; oid: string; technician: boolean }[];
  update: { userId: string; changes: Profile }[];
  turnOff: { userId: string; why: "disabled" | "gone" }[];
  /** Kept on although they left: administrators, or too many at once. */
  kept: { userId: string; why: string }[];
  conflicts: { email: string; why: string }[];
  skipped: number;
  note: string | null;
  /**
   * Object IDs missing from this run. Missing from Entra (or the group) turns an account off only
   * when the run before missed it too: a group read through Graph's advanced queries can lag
   * behind recent changes, and nothing turns an account back on.
   */
  missing: string[];
};

/** The run stops when most users come back without a user name: the app cannot read profiles. */
export class UnreadableUsersError extends Error {}

const clip = (v: string | null | undefined, n: number) => (v ? v.trim().slice(0, n) || null : null);

function profileOf(e: EntraUser, departments: Map<string, string>): Profile {
  return {
    name: clip(e.displayName, 200) ?? undefined,
    jobTitle: clip(e.jobTitle, 200),
    phone: clip(e.businessPhones?.[0], 50),
    mobile: clip(e.mobilePhone, 50),
    employeeId: clip(e.employeeId, 100),
    // Only a department the desk already has, by name; Entra's free text never makes new ones.
    departmentId: e.department ? (departments.get(e.department.trim().toLowerCase()) ?? null) : null,
  };
}

/** The differences between a desk account and its Entra user (empty Entra values clear nothing). */
function changesFor(d: DeskUser, p: Profile): Profile {
  const out: Profile = {};
  if (p.name && p.name !== d.name) out.name = p.name;
  for (const k of ["jobTitle", "phone", "mobile", "employeeId", "departmentId"] as const) if (p[k] && p[k] !== d[k]) out[k] = p[k];
  return out;
}

/**
 * What a sync would do, without doing it. Pure: the Entra users fetched (complete, or the sync
 * stops before this), the desk's accounts, its departments by lower-cased name, and the options.
 */
export function planSync(entra: EntraUser[], desk: DeskUser[], departments: Map<string, string>, o: SyncOptions, missingBefore: ReadonlySet<string> = new Set()): SyncPlan {
  const plan: SyncPlan = { create: [], link: [], update: [], turnOff: [], kept: [], conflicts: [], skipped: 0, note: null, missing: [] };
  // Members come back with only their id when the app may read the group but not users
  // (GroupMember.Read.All without User.Read.All): nothing can be matched, so stop instead of
  // reading everyone as gone.
  const unnamed = entra.filter((e) => !e.userPrincipalName).length;
  if (entra.length && unnamed * 2 > entra.length) throw new UnreadableUsersError(`${unnamed} of ${entra.length} users came back without a user name. Grant the app the application permission User.Read.All (with admin consent).`);
  const byOid = new Map(desk.filter((d) => d.entraOid).map((d) => [d.entraOid!, d]));
  const byEmail = new Map(desk.map((d) => [d.email.toLowerCase(), d]));
  const seen = new Set<string>();

  for (const e of entra) {
    const oid = e.id?.toLowerCase();
    const upn = e.userPrincipalName?.trim().toLowerCase() ?? "";
    // Present in Entra, whatever else: a skipped user is never read as gone.
    if (oid && GUID.test(oid)) seen.add(oid);
    // Guests belong to other organisations, as at sign-in.
    if (!oid || !GUID.test(oid) || e.userType === "Guest" || upn.includes("#ext#") || !upn.includes("@")) {
      plan.skipped++;
      continue;
    }
    const profile = profileOf(e, departments);
    let d = byOid.get(oid);
    if (!d) {
      const named = byEmail.get(upn);
      if (named?.entraOid && named.entraOid !== oid) {
        plan.conflicts.push({ email: upn, why: "The desk account is linked to another Entra user." });
        continue;
      }
      if (named && !linksByUserName(named, o.passwordSignIn ?? "everyone")) {
        plan.conflicts.push({ email: upn, why: "A technician or administrator: links from My account, not by user name." });
        continue;
      }
      if (named) {
        plan.link.push({ userId: named.id, oid, technician: named.userType === "TECHNICIAN" });
        d = named;
      }
    }
    if (d) {
      if (o.updateProfiles) {
        const changes = changesFor(d, profile);
        if (Object.keys(changes).length) plan.update.push({ userId: d.id, changes });
      }
      if (o.turnOffLeavers && e.accountEnabled === false && d.isActive) plan.turnOff.push({ userId: d.id, why: "disabled" });
      continue;
    }
    if (o.createUsers && e.accountEnabled !== false) plan.create.push({ entra: e, email: upn, profile });
  }

  if (o.turnOffLeavers) {
    // Linked accounts whose Entra user is gone (deleted, or out of the synced group): turned off
    // when the run before missed them too; this run's misses are kept for the next one.
    for (const d of desk) {
      if (!d.entraOid || !d.isActive || seen.has(d.entraOid)) continue;
      plan.missing.push(d.entraOid);
      if (missingBefore.has(d.entraOid)) plan.turnOff.push({ userId: d.id, why: "gone" });
    }
    // Administrators are never turned off by a sync: Setup must stay reachable.
    const admins = new Set(desk.filter((d) => d.admin).map((d) => d.id));
    plan.kept.push(...plan.turnOff.filter((t) => admins.has(t.userId)).map((t) => ({ userId: t.userId, why: "Has Setup rights; turn it off by hand." })));
    plan.turnOff = plan.turnOff.filter((t) => !admins.has(t.userId));
    const linkedActive = desk.filter((d) => d.entraOid && d.isActive).length;
    const limit = Math.max(MAX_TURN_OFF_FLOOR, Math.floor(linkedActive * MAX_TURN_OFF_SHARE));
    if (plan.turnOff.length > limit) {
      plan.kept.push(...plan.turnOff.map((t) => ({ userId: t.userId, why: "Too many at once" })));
      plan.note = `${plan.turnOff.length} accounts would be turned off, more than ${limit}; none were. Check the group, then turn them off by hand or sync again.`;
      plan.turnOff = [];
    }
  }
  return plan;
}

const SELECT = "id,displayName,userPrincipalName,accountEnabled,userType,jobTitle,mobilePhone,businessPhones,employeeId,department";

/** Every user of the tenant, or of one group (nested groups included), page by page. */
export async function fetchEntraUsers(c: { tenant: string; clientId: string; secret: string }, groupId: string | null): Promise<EntraUser[]> {
  const conn = { tenant: c.tenant, clientId: c.clientId, secret: c.secret, mailbox: "", cloud: "global" as const };
  const token = await graphToken(conn);
  const graph = graphEndpoints().graph;
  let url: string | null = groupId
    ? `${graph}/v1.0/groups/${encodeURIComponent(groupId)}/transitiveMembers/microsoft.graph.user?$select=${SELECT}&$top=999&$count=true`
    : `${graph}/v1.0/users?$select=${SELECT}&$top=999`;
  const users: EntraUser[] = [];
  for (let page = 0; url; page++) {
    if (page > 500) throw new GraphError("Microsoft Graph kept returning pages; stopped after 500.");
    // Only follow next links Graph gives on its own address.
    if (!url.startsWith(`${graph}/`)) throw new GraphError("Microsoft Graph sent a next page on another address.");
    let res: Response;
    try {
      // The group's OData cast needs the advanced query headers.
      res = await fetch(url, { headers: { authorization: `Bearer ${token}`, ...(groupId ? { ConsistencyLevel: "eventual" } : {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new GraphError(`Microsoft Graph could not be reached (${err instanceof Error ? err.message : String(err)}).`);
    }
    if (res.status === 429) throw new GraphThrottledError("Microsoft Graph asked to slow down; the sync runs again later.");
    const body = (await res.json().catch(() => ({}))) as { value?: EntraUser[]; "@odata.nextLink"?: string; error?: { code?: string; message?: string } };
    if (!res.ok) {
      // The kept token may predate the permissions or their consent: the next run asks for a new one.
      if (res.status === 401 || res.status === 403) forgetGraphToken(conn);
      const why = body.error?.message ?? body.error?.code ?? `HTTP ${res.status}`;
      const hint = res.status === 403 ? " Grant the app the application permission User.Read.All (and GroupMember.Read.All for a group), with admin consent." : res.status === 404 && groupId ? " Check the group's object ID." : "";
      throw new GraphError(`Microsoft Graph refused the request: ${why}.${hint}`, res.status);
    }
    users.push(...(body.value ?? []));
    url = body["@odata.nextLink"] ?? null;
  }
  return users;
}

async function deskUsers(): Promise<DeskUser[]> {
  const rows = await db.user.findMany({
    select: { id: true, email: true, entraOid: true, userType: true, name: true, isActive: true, jobTitle: true, phone: true, mobile: true, employeeId: true, departmentId: true, roles: { select: { role: { select: { permissions: { select: { module: true, action: true } } } } } } },
  });
  return rows.map(({ roles, ...u }) => ({ ...u, admin: hasSetupRights(roles.flatMap((r) => r.role.permissions)) }));
}

export type SyncResult = { created: number; linked: number; updated: number; turnedOff: number; kept: number; conflicts: number; skipped: number; fetched: number; note: string | null };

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
    const entra = await fetchEntraUsers(config, settings.groupId || null);
    const [desk, departments] = await Promise.all([deskUsers(), db.department.findMany({ select: { id: true, name: true } })]);
    // A department name used in more than one site matches none: the desk cannot tell which.
    const names = new Map<string, string | null>();
    for (const d of departments) {
      const k = d.name.trim().toLowerCase();
      names.set(k, names.has(k) ? null : d.id);
    }
    const byName = new Map([...names].filter((e): e is [string, string] => e[1] !== null));
    const before = await getSetting("entraSyncState");
    const { passwordSignIn } = await getSetting("entraSignIn");
    const plan = planSync(entra, desk, byName, { ...settings, passwordSignIn }, new Set(before.missing));
    const requester = await db.role.findUnique({ where: { name: "Requester" }, select: { id: true } });
    let created = 0;
    for (const c of plan.create) {
      // Created between the fetch and now (a sign-in): leave it to the next sync.
      if (await db.user.findFirst({ where: { OR: [{ email: c.email }, { entraOid: c.entra.id.toLowerCase() }] }, select: { id: true } })) continue;
      await db.user.create({ data: { email: c.email, name: c.profile.name ?? c.email, userType: "REQUESTER", customerId: await customerIdForEmail(db, c.email), entraOid: c.entra.id.toLowerCase(), jobTitle: c.profile.jobTitle, phone: c.profile.phone, mobile: c.profile.mobile, employeeId: c.profile.employeeId, departmentId: c.profile.departmentId, ...(requester ? { roles: { create: { roleId: requester.id } } } : {}) } });
      created++;
    }
    for (const l of plan.link) {
      // Only while still unlinked: a sign-in since the fetch may have linked it.
      const { count } = await db.user.updateMany({ where: { id: l.userId, entraOid: null }, data: { entraOid: l.oid } });
      if (count !== 1 || !l.technician) continue;
      // SEC-21: a technician linked by user name is told (requesters are not: the first sync links many).
      await audit({ actorId: by.actorId, actorType: by.actorId ? "user" : "system", action: "user.entra_linked", entityType: "User", entityId: l.userId, changes: { entraOid: l.oid, by: "sync" } });
      await mailOwner(l.userId, LINKED_MAIL.subject, LINKED_MAIL.paragraphs("by the nightly user sync"));
    }
    for (const u of plan.update) await db.user.update({ where: { id: u.userId }, data: u.changes });
    for (const t of plan.turnOff) {
      await db.$transaction([db.user.update({ where: { id: t.userId }, data: { isActive: false } }), db.session.deleteMany({ where: { userId: t.userId } })]);
      await audit({ actorId: by.actorId, actorType: by.actorId ? "user" : "system", action: "user.entra_turned_off", entityType: "User", entityId: t.userId, changes: { reason: t.why === "disabled" ? "Disabled in Entra" : "No longer in Entra (or the group)" } });
    }
    const result: SyncResult = { created, linked: plan.link.length, updated: plan.update.length, turnedOff: plan.turnOff.length, kept: plan.kept.length, conflicts: plan.conflicts.length, skipped: plan.skipped, fetched: entra.length, note: plan.note };
    await record({ at: new Date().toISOString(), ok: true, error: null, missing: settings.turnOffLeavers ? plan.missing : [], result: { ...result, conflictEmails: plan.conflicts.slice(0, 20).map((c) => c.email), missingNow: plan.missing.length } });
    await audit({ actorId: by.actorId, actorType: by.actorId ? "user" : "system", action: "entra.sync", entityType: "Setting.entraSync", changes: result });
    return result;
  } catch (err) {
    // A failed run neither confirms nor forgets anyone missing.
    await record({ at: new Date().toISOString(), ok: false, error: String((err as Error).message ?? err).slice(0, 500), result: null, missing: (await getSetting("entraSyncState")).missing });
    throw err;
  }
}

/** The worker's daily run: only when Setup turned the daily sync on. */
export async function dailyEntraSync() {
  if (!(await getSetting("entraSync")).daily) return { notRun: "off" };
  return runEntraSync();
}
