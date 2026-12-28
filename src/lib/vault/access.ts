// Phase 512: who may open Passwords. Two ways in: a role that holds the "passwords" right (as before:
// administrators and the Password keeper role), or a row of a person's own, given by an administrator in
// Setup > Password manager: a level (see and copy / change too) and the sites it reaches. This file
// says how far each reaches, gives and takes the rows, and finds what someone who left still knows.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/auth/user-context";
import { LEVEL_ACTIONS, LEVELS, type AccessLevel, type VaultAction } from "./levels";
import { freshUntil, LOCKED, VaultError, type VaultActor } from "./service";

/** Every login, or those at these sites; null for none. */
export type VaultReach = "all" | string[] | null;

/** How far a person's right to do this in Passwords reaches, by role and by their own access together. */
export async function vaultReach(user: Pick<CurrentUser, "grants" | "siteIds" | "passwordAccess">, action: VaultAction): Promise<VaultReach> {
  // A role limited to sites reaches the person's own sites; their own access reaches the ones chosen for it.
  const byRole = scopeFor(user.grants.filter((g) => g.by !== "access"), "passwords", action);
  if (byRole === "ALL") return "all";
  const sites = new Set(byRole === "SITE" ? user.siteIds : []);
  const own = user.passwordAccess;
  if (own && LEVEL_ACTIONS[own.level].includes(action)) {
    if (own.allSites) return "all";
    for (const s of await db.site.findMany({ where: { OR: [{ id: { in: own.siteIds } }, { customerId: { in: own.customerIds } }] }, select: { id: true } })) sites.add(s.id);
  }
  return sites.size ? [...sites] : null;
}

/**
 * Whether someone may say who has access: administrators of users for the whole desk whose role opens and
 * changes every password. Nobody gives what they do not hold themself: who manages users and was let in to
 * one site cannot let themself in to the others.
 */
export const mayGiveAccess = (user: Pick<CurrentUser, "grants">) => {
  const byRole = user.grants.filter((g) => g.by !== "access");
  return scopeFor(byRole, "admin.users", "manage") === "ALL" && (["view", "reveal", "edit"] as const).every((a) => scopeFor(byRole, "passwords", a) === "ALL");
};

export type AccessInput = { userId: string; level: AccessLevel; allSites: boolean; customerIds: string[]; siteIds: string[] };

/** "Sunrise Textiles (all sites), Clinic": which sites, in words. */
export async function placesText(a: { allSites: boolean; customerIds: string[]; siteIds: string[] }): Promise<string> {
  if (a.allSites) return "All sites";
  const [customers, sites] = await Promise.all([
    db.customer.findMany({ where: { id: { in: a.customerIds } }, orderBy: { name: "asc" }, select: { name: true } }),
    db.site.findMany({ where: { id: { in: a.siteIds } }, orderBy: { name: "asc" }, select: { name: true } }),
  ]);
  return [...customers.map((c) => `${c.name} (all sites)`), ...sites.map((s) => s.name)].join(", ") || "No site";
}

/**
 * Gives a technician access, or changes what they have. Only with a code typed just now, though
 * Passwords themselves stay open all day: a computer left open must not be enough to let someone
 * else in. Written to the log and the audit trail, and told to the person and to the administrators.
 */
export async function saveAccess(actor: VaultActor, input: AccessInput): Promise<void> {
  if (!(await freshUntil(actor))) throw new VaultError(LOCKED, {}, "locked");
  if (!Object.hasOwn(LEVELS, input.level)) throw new VaultError("Check the highlighted fields.", { level: ["Choose one of the two."] });
  const person = await db.user.findFirst({ where: { id: input.userId, isActive: true, userType: "TECHNICIAN" }, select: { id: true, name: true, passwordAccess: true } });
  if (!person) throw new VaultError("Check the highlighted fields.", { userId: ["Choose a technician from the list."] });
  const { allSites } = input;
  const [customers, sites] = allSites
    ? [[], []]
    : await Promise.all([
        db.customer.findMany({ where: { id: { in: input.customerIds } }, select: { id: true } }),
        db.site.findMany({ where: { id: { in: input.siteIds } }, select: { id: true, customerId: true } }),
      ]);
  const customerIds = customers.map((c) => c.id);
  // A site of a customer chosen whole needs no line of its own.
  const siteIds = sites.filter((s) => !s.customerId || !customerIds.includes(s.customerId)).map((s) => s.id);
  if (!allSites && !customerIds.length && !siteIds.length) throw new VaultError("Check the highlighted fields.", { places: ["Choose at least one site, or all sites."] });
  const data = { level: input.level, allSites, customerIds, siteIds, givenById: actor.id };
  const text = `${LEVELS[input.level]}. ${await placesText(data)}`.slice(0, 500);
  const had = person.passwordAccess;
  await db.$transaction(async (tx) => {
    await tx.passwordAccess.upsert({ where: { userId: person.id }, create: { userId: person.id, ...data }, update: data });
    await tx.credentialEvent.create({ data: { label: person.name.slice(0, 200), actorId: actor.id, actorName: actor.name.slice(0, 200), action: had ? "ACCESS_CHANGED" : "ACCESS_GIVEN", detail: text, ipAddress: actor.ip } });
    await audit({ actorId: actor.id, action: had ? "vault.access_changed" : "vault.access_given", entityType: "User", entityId: person.id, ipAddress: actor.ip, changes: { person: person.name, access: text } }, tx);
    if (!had) await tx.notification.create({ data: { userId: person.id, title: "You can now open Passwords", body: `${actor.name} gave you access: ${text}. It opens with a code from your phone app.`.slice(0, 1000), link: "/passwords", entityType: "User", entityId: person.id } });
    await tellAdministrators(tx, actor, person.id, `${actor.name} ${had ? "changed" : "gave"} ${person.name}'s access to Passwords`, text);
  });
}

/** Takes someone's own access away, with a code typed just now. What a role gives them stays with the role. */
export async function takeAccess(actor: VaultActor, userId: string): Promise<void> {
  if (!(await freshUntil(actor))) throw new VaultError(LOCKED, {}, "locked");
  await db.$transaction(async (tx) => {
    const gone = await tx.passwordAccess.findUnique({ where: { userId }, select: { user: { select: { id: true, name: true } } } });
    if (!gone) return;
    await tx.passwordAccess.delete({ where: { userId } });
    // Whatever they have open shuts now, not at the end of the day.
    await tx.session.updateMany({ where: { userId }, data: { vaultUnlockedUntil: null } });
    await tx.credentialEvent.create({ data: { label: gone.user.name.slice(0, 200), actorId: actor.id, actorName: actor.name.slice(0, 200), action: "ACCESS_TAKEN", detail: null, ipAddress: actor.ip } });
    await audit({ actorId: actor.id, action: "vault.access_taken", entityType: "User", entityId: userId, ipAddress: actor.ip, changes: { person: gone.user.name } }, tx);
    await tellAdministrators(tx, actor, userId, `${actor.name} took ${gone.user.name}'s access to Passwords away`, "The passwords they opened are listed in Setup > Password manager.");
  });
}

/** A note under the bell of everyone who manages users, but for whoever did it and the person it is about. */
async function tellAdministrators(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], actor: VaultActor, about: string, title: string, body: string) {
  const admins = await tx.user.findMany({
    where: { isActive: true, userType: "TECHNICIAN", id: { notIn: [actor.id, about] }, roles: { some: { role: { permissions: { some: { module: "admin.users", action: "manage", scope: "ALL" } } } } } },
    select: { id: true },
  });
  if (admins.length) await tx.notification.createMany({ data: admins.map((a) => ({ userId: a.id, title: title.slice(0, 250), body: body.slice(0, 1000), link: "/admin/password-manager", entityType: "User", entityId: about })) });
}

export type KnownPassword = { id: string; systemName: string; kind: string; customer: string | null; site: string | null; username: string | null; knownSince: Date };
export type Known = { opened: number; changed: number; toChange: KnownPassword[] };

/**
 * The passwords a person knows as they are today: they set the one in use, or showed or copied it
 * since it was set. One changed by someone else since is no longer known to them. Archived logins are
 * left out. This is what to change when they leave.
 */
export async function passwordsKnownBy(userId: string): Promise<Known> {
  const [opens, set] = await Promise.all([
    db.credentialEvent.groupBy({ by: ["credentialId"], where: { actorId: userId, credentialId: { not: null }, action: { in: ["SHOWN", "COPIED"] }, detail: "Current password" }, _max: { at: true } }),
    db.credentialSecret.findMany({ where: { createdById: userId }, select: { credentialId: true, version: true, createdAt: true } }),
  ]);
  const lastOpen = new Map(opens.map((o) => [o.credentialId!, o._max.at!]));
  const ids = [...new Set([...lastOpen.keys(), ...set.map((s) => s.credentialId)])];
  if (!ids.length) return { opened: 0, changed: 0, toChange: [] };
  const rows = await db.credential.findMany({
    where: { id: { in: ids }, isArchived: false },
    orderBy: [{ customer: { name: "asc" } }, { site: { name: "asc" } }, { kind: "asc" }, { systemName: "asc" }],
    select: { id: true, systemName: true, kind: true, username: true, currentVersion: true, passwordChangedAt: true, createdAt: true, customer: { select: { name: true } }, site: { select: { name: true } } },
  });
  const toChange: KnownPassword[] = [];
  for (const c of rows) {
    const theirs = set.find((s) => s.credentialId === c.id && s.version === c.currentVersion);
    const opened = lastOpen.get(c.id);
    const seen = opened && opened >= (c.passwordChangedAt ?? c.createdAt) ? opened : null;
    if (theirs || seen) toChange.push({ id: c.id, systemName: c.systemName, kind: c.kind, customer: c.customer?.name ?? null, site: c.site?.name ?? null, username: c.username, knownSince: theirs?.createdAt ?? seen! });
  }
  return { opened: rows.length, changed: rows.length - toChange.length, toChange };
}

/** People whose sign-in is switched off and who used Passwords, with what they still know. Those with something to change come first, and none of those is left out. */
export async function leavers(): Promise<({ id: string; name: string } & Known)[]> {
  const gone = await db.user.findMany({
    where: { isActive: false, OR: [{ credentialEvents: { some: { action: { in: ["SHOWN", "COPIED"] } } } }, { credentialSecrets: { some: {} } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const all: ({ id: string; name: string } & Known)[] = [];
  for (let i = 0; i < gone.length; i += 20) all.push(...(await Promise.all(gone.slice(i, i + 20).map(async (p) => ({ ...p, ...(await passwordsKnownBy(p.id)) })))));
  all.sort((a, b) => b.toChange.length - a.toChange.length || a.name.localeCompare(b.name));
  return all.filter((p, i) => p.toChange.length || i < 100);
}
