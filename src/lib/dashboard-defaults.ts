// Phase 369: standard dashboard layouts an administrator sets for everyone, a role or a technician
// group. A person without a layout of their own gets, per dashboard, the first that applies:
//   1. a technician group of theirs (the lowest rank, then the group's name),
//   2. a role of theirs (the lowest rank, then the role's name),
//   3. everyone's,
//   4. the built-in standard layout.
// They can still arrange or customise the dashboard: that becomes their own layout. Server only.
import { audit } from "@/lib/audit";
import { DASHBOARDS, ownLayout, type DashboardKey, type LayoutItem } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";

export type Audience = { kind: "everyone" } | { kind: "role"; id: string } | { kind: "group"; id: string };
export type AudienceKind = Audience["kind"];

/** Where a layout comes from, for "You see …" on Customise and the list in Setup. */
export type LayoutSource = { kind: "own" } | { kind: "builtin" } | { kind: "everyone" } | { kind: "role" | "group"; name: string };

/** Who sets the standard layouts: the help desk administrators. */
export const DASHBOARDS_ADMIN_AREA = "admin.helpdesk";

const ID = /^[A-Za-z0-9_-]{1,40}$/;

export const targetOf = (a: Audience) => (a.kind === "everyone" ? "everyone" : `${a.kind}:${a.id}`);

/** The audience in a `target` value ("everyone", "role:<id>", "group:<id>"); null when unreadable. */
export function parseTarget(raw: unknown): Audience | null {
  if (raw === "everyone") return { kind: "everyone" };
  if (typeof raw !== "string") return null;
  const m = /^(role|group):(.+)$/.exec(raw);
  return m && ID.test(m[2]) ? { kind: m[1] as "role" | "group", id: m[2] } : null;
}

/** How the source is named to the person. */
export function sourceLabel(s: LayoutSource): string {
  switch (s.kind) {
    case "own":
      return "your own layout";
    case "builtin":
      return "the built-in standard layout";
    case "everyone":
      return "the standard layout set for everyone";
    case "role":
      return `the standard layout set for the ${s.name} role`;
    case "group":
      return `the standard layout set for the ${s.name} group`;
  }
}

type Row = { layout: unknown; rank: number; target: string; role: { name: string } | null; group: { name: string } | null };

/** The first of the rows that applies, by the order above (pure, for the tests and the page). */
export function pickDefault(rows: Row[], dashboard: DashboardKey): { layout: LayoutItem[]; source: LayoutSource } | null {
  const kindOf = (r: Row): AudienceKind => (r.target === "everyone" ? "everyone" : r.target.startsWith("group:") ? "group" : "role");
  const nameOf = (r: Row) => r.group?.name ?? r.role?.name ?? "";
  const order: AudienceKind[] = ["group", "role", "everyone"];
  const sorted = [...rows].sort((a, b) => order.indexOf(kindOf(a)) - order.indexOf(kindOf(b)) || a.rank - b.rank || nameOf(a).localeCompare(nameOf(b)) || a.target.localeCompare(b.target));
  for (const r of sorted) {
    const layout = ownLayout({ [dashboard]: r.layout }, dashboard);
    if (!layout) continue;
    const kind = kindOf(r);
    return { layout, source: kind === "everyone" ? { kind: "everyone" } : { kind, name: nameOf(r) } };
  }
  return null;
}

/** The standard layout that applies to a person for a dashboard (not their own). */
export async function standardFor(user: { id: string; groupIds: string[] }, dashboard: DashboardKey): Promise<{ layout: LayoutItem[]; source: LayoutSource }> {
  const roleIds = (await db.userRole.findMany({ where: { userId: user.id }, select: { roleId: true } })).map((r) => r.roleId);
  const rows = await db.dashboardDefault.findMany({
    where: {
      dashboard,
      OR: [{ target: "everyone" }, ...(roleIds.length ? [{ roleId: { in: roleIds } }] : []), ...(user.groupIds.length ? [{ groupId: { in: user.groupIds } }] : [])],
    },
    select: { layout: true, rank: true, target: true, role: { select: { name: true } }, group: { select: { name: true } } },
  });
  return pickDefault(rows, dashboard) ?? { layout: DASHBOARDS[dashboard].standard, source: { kind: "builtin" } };
}

/** A person's layout of a dashboard and where it comes from. */
export async function layoutFor(user: { id: string; groupIds: string[] }, stored: unknown, dashboard: DashboardKey): Promise<{ layout: LayoutItem[]; source: LayoutSource }> {
  const own = ownLayout(stored, dashboard);
  return own ? { layout: own, source: { kind: "own" } } : standardFor(user, dashboard);
}

/** The standard layouts set for a dashboard, in the order they apply. */
export async function listDefaults(dashboard: DashboardKey) {
  const rows = await db.dashboardDefault.findMany({
    where: { dashboard },
    include: { role: { select: { name: true } }, group: { select: { name: true } }, updatedBy: { select: { name: true } } },
  });
  const kind = (t: string): AudienceKind => (t === "everyone" ? "everyone" : t.startsWith("group:") ? "group" : "role");
  const order: AudienceKind[] = ["group", "role", "everyone"];
  return rows
    .map((r) => ({ ...r, kind: kind(r.target), name: r.group?.name ?? r.role?.name ?? "Everyone", widgets: ownLayout({ [dashboard]: r.layout }, dashboard)?.length ?? 0 }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.rank - b.rank || a.name.localeCompare(b.name));
}

/** The layout the editor starts from: the one set for this audience, else everyone's, else the built-in one. */
export async function startingLayout(dashboard: DashboardKey, audience: Audience): Promise<LayoutItem[]> {
  const rows = await db.dashboardDefault.findMany({ where: { dashboard, target: { in: [targetOf(audience), "everyone"] } }, select: { target: true, layout: true } });
  const pick = (t: string) => ownLayout({ [dashboard]: rows.find((r) => r.target === t)?.layout }, dashboard);
  return pick(targetOf(audience)) ?? pick("everyone") ?? DASHBOARDS[dashboard].standard;
}

/** The audience's name, or null when the role or group does not exist. */
export async function audienceName(a: Audience): Promise<string | null> {
  if (a.kind === "everyone") return "Everyone";
  const row = a.kind === "role" ? await db.role.findUnique({ where: { id: a.id }, select: { name: true } }) : await db.technicianGroup.findUnique({ where: { id: a.id }, select: { name: true } });
  return row?.name ?? null;
}

/** Sets (or replaces) the standard layout of a dashboard for an audience. A new role or group one goes last of its kind. */
export async function saveDefault(actor: { id: string }, dashboard: DashboardKey, audience: Audience, layout: LayoutItem[]) {
  const name = await audienceName(audience);
  if (!name) return { error: "That role or group no longer exists." } as const;
  if (!layout.length) return { error: "Keep at least one widget on the dashboard." } as const;
  const target = targetOf(audience);
  const existing = await db.dashboardDefault.findUnique({ where: { dashboard_target: { dashboard, target } }, select: { id: true } });
  const rank = existing ? undefined : ((await db.dashboardDefault.aggregate({ where: { dashboard, target: { startsWith: audience.kind === "everyone" ? "everyone" : `${audience.kind}:` } }, _max: { rank: true } }))._max.rank ?? -1) + 1;
  const row = await db.dashboardDefault.upsert({
    where: { dashboard_target: { dashboard, target } },
    create: { dashboard, target, roleId: audience.kind === "role" ? audience.id : null, groupId: audience.kind === "group" ? audience.id : null, rank: rank ?? 0, layout, updatedById: actor.id },
    update: { layout, updatedById: actor.id },
  });
  await audit({ actorId: actor.id, action: existing ? "update" : "create", entityType: "DashboardDefault", entityId: row.id, changes: { dashboard, audience: name, layout } });
  return { ok: true } as const;
}

/** Removes one standard layout: the people it applied to get the next that applies. */
export async function deleteDefault(actor: { id: string }, id: string) {
  const row = await db.dashboardDefault.findUnique({ where: { id }, include: { role: { select: { name: true } }, group: { select: { name: true } } } });
  if (!row) return;
  await db.dashboardDefault.delete({ where: { id } });
  await audit({ actorId: actor.id, action: "delete", entityType: "DashboardDefault", entityId: id, changes: { dashboard: row.dashboard, audience: row.group?.name ?? row.role?.name ?? "Everyone" } });
}

/** Moves a role's or group's layout one place earlier or later among its kind (which applies first). */
export async function moveDefault(actor: { id: string }, id: string, direction: "up" | "down") {
  const row = await db.dashboardDefault.findUnique({ where: { id }, select: { dashboard: true, target: true } });
  if (!row || row.target === "everyone" || !Object.hasOwn(DASHBOARDS, row.dashboard)) return;
  const kind = row.target.startsWith("group:") ? "group" : "role";
  const same = (await listDefaults(row.dashboard as DashboardKey)).filter((r) => r.kind === kind);
  const at = same.findIndex((r) => r.id === id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= same.length) return;
  const ids = same.map((r) => r.id);
  [ids[at], ids[to]] = [ids[to], ids[at]];
  await db.$transaction(ids.map((rid, rank) => db.dashboardDefault.update({ where: { id: rid }, data: { rank } })));
  await audit({ actorId: actor.id, action: "update", entityType: "DashboardDefault", entityId: id, changes: { rank: to } });
}
