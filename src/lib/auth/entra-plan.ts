// What a sync from Microsoft Entra ID would do, without doing it (Phases 163 and 480). Pure: the
// Entra users read, the desk's accounts, its departments and sites, and the options go in; a plan
// comes out. The run (entra-sync.ts) carries the plan out, and Setup's preview only shows it.
//
// When both sides have a value, Microsoft's wins; an empty or unusable one there changes nothing, so
// what someone typed in the desk is never wiped by a blank. The one exception is the site: it is
// filled in only for a requester who has none, because a technician's site decides what they see.
import { DETAIL_KEYS, LISTED, type DetailKey, type ManagerWhy, type SyncDetails } from "./entra-details";
import { GUID } from "./entra";
import { linksByUserName, type PasswordSignIn } from "./entra-link-rule";

/** A sync never turns off more than this share of the linked accounts at once (a wrong group). */
const MAX_TURN_OFF_SHARE = 0.25;
const MAX_TURN_OFF_FLOOR = 5;

export type EntraManager = { id: string; displayName?: string | null; accountEnabled?: boolean | null };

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
  givenName?: string | null;
  surname?: string | null;
  mail?: string | null;
  officeLocation?: string | null;
  companyName?: string | null;
  streetAddress?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  /** Null: they have none. Undefined: not read (the switch is off), or Graph did not return them. */
  manager?: EntraManager | null;
};

/** The person columns a sync copies as they are. */
type Texts = Partial<Record<Exclude<DetailKey, "name" | "departmentId" | "siteId" | "reportingToId">, string | null>>;
export type Profile = Texts & { name?: string; departmentId?: string | null; siteId?: string | null };

export type DeskUser = Texts & {
  id: string;
  email: string;
  entraOid: string | null;
  userType: "TECHNICIAN" | "REQUESTER";
  name: string;
  isActive: boolean;
  departmentId: string | null;
  siteId?: string | null;
  reportingToId?: string | null;
  /** Holds Setup rights: never turned off by a sync. */
  admin: boolean;
};

/** passwordSignIn: Setup > Sign in with Microsoft's rule; without it, as if passwords were for everyone. */
export type SyncOptions = { createUsers: boolean; updateProfiles: boolean; turnOffLeavers: boolean; sites?: boolean; passwordSignIn?: PasswordSignIn };

/** Ids by name (nameKey); null for a name several have, so none can be picked. */
export type ByName = ReadonlyMap<string, string | null>;

/** Names are compared without regard to case or doubled spaces. */
export const nameKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export function byName(rows: readonly { id: string; name: string }[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const r of rows) out.set(nameKey(r.name), out.has(nameKey(r.name)) ? null : r.id);
  return out;
}

type Named = { name: string; people: number };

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
  /** Phase 480: what is filled in and what is left out, for Setup to show. */
  people: number;
  fields: Record<DetailKey, { has: number; changes: number }>;
  unknownDepartments: Named[];
  severalDepartments: Named[];
  unmatchedOffices: Named[];
  technicianOffices: number;
};

/** The run stops when most users come back without a user name: the app cannot read profiles. */
export class UnreadableUsersError extends Error {}

const clip = (v: string | null | undefined, n: number) => (v ? v.trim().slice(0, n).trim() || null : null);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The Entra values that are copied as they are, cut to what the person's form accepts. */
function textsOf(e: EntraUser, email: string): Texts {
  const mail = clip(e.mail, 254)?.toLowerCase() ?? null;
  return {
    firstName: clip(e.givenName, 100),
    lastName: clip(e.surname, 100),
    jobTitle: clip(e.jobTitle, 100),
    // Graph keeps one business phone per person, although it sends a list.
    phone: clip(e.businessPhones?.find((p) => p?.trim()), 50),
    mobile: clip(e.mobilePhone, 50),
    employeeId: clip(e.employeeId, 50),
    officeLocation: clip(e.officeLocation, 200),
    company: clip(e.companyName, 200),
    streetAddress: clip(e.streetAddress, 500),
    city: clip(e.city, 100),
    state: clip(e.state, 100),
    postalCode: clip(e.postalCode, 40),
    country: clip(e.country, 100),
    // Only one that differs from the address the desk has: never used to sign in or to match.
    otherEmail: mail && mail !== email.toLowerCase() && EMAIL.test(mail) ? mail : null,
  };
}

/** The differences between a desk account and its Entra user (empty Entra values clear nothing). */
function changesFor(d: DeskUser, p: Profile): Profile {
  const out: Record<string, string> = {};
  for (const k of DETAIL_KEYS) {
    if (k === "reportingToId") continue;
    const v = p[k];
    if (v && v !== (d[k] ?? null)) out[k] = v;
  }
  return out as Profile;
}

/** Counts people per name, under the name as first seen; most people first. */
function tally() {
  const seen = new Map<string, Named>();
  return {
    add(name: string) {
      const k = nameKey(name);
      const n = seen.get(k) ?? { name: name.trim().replace(/\s+/g, " ").slice(0, 200), people: 0 };
      n.people++;
      seen.set(k, n);
    },
    list: () => [...seen.values()].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name)),
  };
}

/**
 * What a sync would do, managers aside (planManagers: they need everyone linked first). `entra` is
 * complete, or the sync stops before this.
 */
export function planSync(entra: EntraUser[], desk: DeskUser[], departments: ByName, o: SyncOptions, missingBefore: ReadonlySet<string> = new Set(), sites: ByName = new Map()): SyncPlan {
  const fields = Object.fromEntries(DETAIL_KEYS.map((k) => [k, { has: 0, changes: 0 }])) as SyncPlan["fields"];
  const plan: SyncPlan = { create: [], link: [], update: [], turnOff: [], kept: [], conflicts: [], skipped: 0, note: null, missing: [], people: 0, fields, unknownDepartments: [], severalDepartments: [], unmatchedOffices: [], technicianOffices: 0 };
  // Members come back with only their id when the app may read the group but not users
  // (GroupMember.Read.All without User.Read.All): nothing can be matched, so stop instead of
  // reading everyone as gone.
  const unnamed = entra.filter((e) => !e.userPrincipalName).length;
  if (entra.length && unnamed * 2 > entra.length) throw new UnreadableUsersError(`${unnamed} of ${entra.length} users came back without a user name. Grant the app the application permission User.Read.All (with admin consent).`);
  const byOid = new Map(desk.filter((d) => d.entraOid).map((d) => [d.entraOid!, d]));
  const byEmail = new Map(desk.map((d) => [d.email.toLowerCase(), d]));
  const seen = new Set<string>();
  const unknown = tally();
  const several = tally();
  const offices = tally();

  /** The profile the desk would keep for this Entra user, with their department and site looked up. */
  const profileFor = (e: EntraUser, d: DeskUser | null, email: string): Profile => {
    const texts = textsOf(e, email);
    const profile: Profile = { ...texts, name: clip(e.displayName, 200) ?? undefined, departmentId: null, siteId: null };
    // Nothing of theirs is copied: nothing of theirs is left out, and no department is made for them.
    if (d && !o.updateProfiles) return profile;
    if (e.department?.trim()) {
      const id = departments.get(nameKey(e.department));
      if (id) profile.departmentId = id;
      else (id === null ? several : unknown).add(e.department);
    }
    if (texts.officeLocation) {
      const id = sites.get(nameKey(texts.officeLocation));
      if (!id) offices.add(texts.officeLocation);
      else if (d?.userType === "TECHNICIAN") plan.technicianOffices++;
      else if (o.sites && !d?.siteId) profile.siteId = id;
    }
    return profile;
  };
  const count = (e: EntraUser, profile: Profile, changes: Profile) => {
    plan.people++;
    for (const k of DETAIL_KEYS) {
      if (k === "reportingToId") continue;
      // A department the desk lacks, or a site they have already, is still something Microsoft has.
      const has = k === "departmentId" ? e.department?.trim() : k === "siteId" ? profile.officeLocation && sites.get(nameKey(profile.officeLocation)) : profile[k];
      if (has) fields[k].has++;
      if (changes[k]) fields[k].changes++;
    }
  };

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
      const profile = profileFor(e, d, d.email);
      const changes = o.updateProfiles ? changesFor(d, profile) : {};
      if (Object.keys(changes).length) plan.update.push({ userId: d.id, changes });
      count(e, profile, changes);
      if (o.turnOffLeavers && e.accountEnabled === false && d.isActive) plan.turnOff.push({ userId: d.id, why: "disabled" });
      continue;
    }
    if (o.createUsers && e.accountEnabled !== false) {
      const profile = profileFor(e, null, upn);
      plan.create.push({ entra: e, email: upn, profile });
      count(e, profile, profile);
    }
  }
  plan.unknownDepartments = unknown.list();
  plan.severalDepartments = several.list();
  plan.unmatchedOffices = offices.list();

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

/** A desk person as the manager step needs them. `id` is "new:<object ID>" for one not added yet (a preview). */
export type LinePerson = { id: string; entraOid: string | null; reportingToId: string | null; userType: "TECHNICIAN" | "REQUESTER"; isActive: boolean };

/** The id a preview gives someone the sync would add. */
export const newId = (oid: string) => `new:${oid.toLowerCase()}`;

/** The desk's people as they would be after the plan: what a preview hands to planManagers. */
export function peopleAfter(desk: DeskUser[], plan: SyncPlan): LinePerson[] {
  const linked = new Map(plan.link.map((l) => [l.userId, l.oid]));
  const off = new Set(plan.turnOff.map((t) => t.userId));
  return [
    ...desk.map((d) => ({ id: d.id, entraOid: d.entraOid ?? linked.get(d.id) ?? null, reportingToId: d.reportingToId ?? null, userType: d.userType, isActive: d.isActive && !off.has(d.id) })),
    ...plan.create.map((c) => ({ id: newId(c.entra.id), entraOid: c.entra.id.toLowerCase(), reportingToId: null, userType: "REQUESTER" as const, isActive: true })),
  ];
}

export type ManagerPlan = {
  set: { id: string; managerId: string; was: string | null }[];
  /** How many desk people have a manager in Microsoft. */
  has: number;
  left: { id: string; managerId: string | null; manager: string | null; why: ManagerWhy }[];
};

/**
 * Who should report to whom, once everyone is added and linked. A manager is matched by their Entra
 * object ID only, never by name. One who cannot be used is listed and changes nothing, and so is a
 * manager who would close a circle, hand-made reporting lines included.
 */
export function planManagers(entra: EntraUser[], people: LinePerson[]): ManagerPlan {
  const plan: ManagerPlan = { set: [], has: 0, left: [] };
  const byOid = new Map(people.filter((p) => p.entraOid).map((p) => [p.entraOid!, p]));
  const read = new Set(entra.map((e) => e.id.toLowerCase()));
  const now = new Map(people.map((p) => [p.id, p.reportingToId]));
  const wanted = new Map<string, string>();
  for (const e of entra) {
    const person = byOid.get(e.id.toLowerCase());
    if (!person || !e.manager?.id) continue;
    plan.has++;
    const oid = e.manager.id.toLowerCase();
    const manager = byOid.get(oid);
    const leave = (why: ManagerWhy) => plan.left.push({ id: person.id, managerId: manager?.id ?? null, manager: manager ? null : (clip(e.manager!.displayName, 200) ?? "Someone without a name"), why });
    if (oid === person.entraOid) leave("self");
    else if (manager && manager.id === person.reportingToId) continue;
    else if (e.manager.accountEnabled === false) leave("disabled");
    else if (!manager) leave(read.has(oid) ? "not_in_desk" : "outside");
    else if (!manager.isActive) leave("off");
    else wanted.set(person.id, manager.id);
  }

  // Drop every wanted link that lies on a circle, and look again: the older link that takes its
  // place may close another one. Ends, because each round drops at least one.
  for (;;) {
    const circle = new Set<string>();
    const done = new Set<string>();
    for (const start of wanted.keys()) {
      const path: string[] = [];
      const at = new Map<string, number>();
      let id: string | null = start;
      while (id && !done.has(id) && !at.has(id)) {
        at.set(id, path.length);
        path.push(id);
        id = wanted.get(id) ?? now.get(id) ?? null;
      }
      if (id && at.has(id)) for (const p of path.slice(at.get(id)!)) if (wanted.has(p)) circle.add(p);
      for (const p of path) done.add(p);
    }
    if (!circle.size) break;
    for (const id of circle) {
      plan.left.push({ id, managerId: wanted.get(id)!, manager: null, why: "circle" });
      wanted.delete(id);
    }
  }
  plan.set = [...wanted].map(([id, managerId]) => ({ id, managerId, was: now.get(id) ?? null }));
  return plan;
}

/**
 * Who an escalation cannot go up from (the walk of nextManager in requests/escalation-chain.ts,
 * leave aside): the active technicians with no active technician anywhere above them. And the
 * managers who are not active technicians, whom no escalation reaches.
 */
export function escalationCover(people: LinePerson[], set: ManagerPlan["set"]): SyncDetails["escalation"] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const above = new Map(people.map((p) => [p.id, p.reportingToId]));
  for (const s of set) above.set(s.id, s.managerId);
  const receives = (id: string) => byId.get(id)?.isActive === true && byId.get(id)?.userType === "TECHNICIAN";
  const technicians = people.filter((p) => receives(p.id));
  const without = technicians.filter((t) => {
    const seen = new Set([t.id]);
    let id = above.get(t.id) ?? null;
    while (id && !seen.has(id)) {
      if (receives(id)) return false;
      seen.add(id);
      id = above.get(id) ?? null;
    }
    return true;
  });
  const reports = new Map<string, number>();
  for (const p of people) {
    const m = above.get(p.id);
    if (m && !receives(m)) reports.set(m, (reports.get(m) ?? 0) + 1);
  }
  const others = [...reports].map(([id, n]) => ({ id, people: n })).sort((a, b) => b.people - a.people);
  return {
    technicians: technicians.length,
    withoutCount: without.length,
    without: without.slice(0, LISTED).map((t) => ({ id: t.id, managerId: above.get(t.id) ?? null })),
    otherManagersCount: others.length,
    otherManagers: others.slice(0, LISTED),
  };
}

/** The plan as Setup shows it. `made`: the departments the run made, or would make. */
export function detailsOf(plan: SyncPlan, managers: ManagerPlan, people: LinePerson[], on: { managers: boolean; createDepartments: boolean; sites: boolean }, made: string[]): SyncDetails {
  return {
    people: plan.people,
    fields: { ...plan.fields, reportingToId: { has: managers.has, changes: managers.set.length } },
    managers: { on: on.managers, leftCount: managers.left.length, left: managers.left.slice(0, LISTED) },
    departments: { on: on.createDepartments, made, unknown: plan.unknownDepartments.slice(0, LISTED), several: plan.severalDepartments.slice(0, LISTED) },
    offices: { on: on.sites, unmatchedCount: plan.unmatchedOffices.length, unmatched: plan.unmatchedOffices.slice(0, LISTED), technicians: plan.technicianOffices },
    escalation: escalationCover(people, managers.set),
  };
}
