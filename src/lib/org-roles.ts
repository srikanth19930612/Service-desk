// Organisation roles: CEO, Site Manager, Department Head, Group Head... Each role is held by
// one person per scope (the organisation, or each region, site, department or technician
// group). Request templates can name a role as an approver, and business rules can email
// it; the holder is looked up for the request's own site, department and group.
import type { OrgRoleLevel, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

export const ORG_SCOPE = "ORG";
export const ORG_LEVEL_LABEL: Record<OrgRoleLevel, string> = {
  ORGANIZATION: "Organisation",
  REGION: "Region",
  SITE: "Site",
  DEPARTMENT: "Department",
  GROUP: "Technician group",
};

/** Where a request sits, for finding the right holder. */
export type OrgContext = { siteId: string | null; departmentId: string | null; groupId: string | null; regionId?: string | null };

/** The scope id a role of this level uses for the context, or null when it has none. Pure. */
export function scopeOf(level: OrgRoleLevel, ctx: OrgContext): string | null {
  switch (level) {
    case "ORGANIZATION":
      return ORG_SCOPE;
    case "REGION":
      return ctx.regionId ?? null;
    case "SITE":
      return ctx.siteId;
    case "DEPARTMENT":
      return ctx.departmentId;
    case "GROUP":
      return ctx.groupId;
  }
}

/** Fills in the region from the site when it is not given. */
async function withRegion(tx: Tx, ctx: OrgContext): Promise<OrgContext> {
  if (ctx.regionId !== undefined || !ctx.siteId) return ctx;
  const site = await tx.site.findUnique({ where: { id: ctx.siteId }, select: { regionId: true } });
  return { ...ctx, regionId: site?.regionId ?? null };
}

/** Active holders (user ids) of these roles for a context; roles without one are left out. */
export async function holdersFor(tx: Tx, roleIds: string[], context: OrgContext): Promise<Record<string, string>> {
  if (!roleIds.length) return {};
  const ctx = await withRegion(tx, context);
  const roles = await tx.orgRole.findMany({ where: { id: { in: roleIds }, isActive: true }, select: { id: true, level: true } });
  const wanted = roles.flatMap((r) => {
    const scopeId = scopeOf(r.level, ctx);
    return scopeId ? [{ roleId: r.id, scopeId }] : [];
  });
  if (!wanted.length) return {};
  const rows = await tx.orgRoleHolder.findMany({ where: { OR: wanted, user: { isActive: true } }, select: { roleId: true, userId: true } });
  return Object.fromEntries(rows.map((r) => [r.roleId, r.userId]));
}

/** Same, by role name (business rules name roles as "role:Department Head"). */
export async function holderEmailsByName(tx: Tx, names: string[], context: OrgContext): Promise<string[]> {
  if (!names.length) return [];
  const roles = await tx.orgRole.findMany({ where: { name: { in: names, mode: "insensitive" } }, select: { id: true } });
  const holders = await holdersFor(tx, roles.map((r) => r.id), context);
  const users = await tx.user.findMany({ where: { id: { in: Object.values(holders) }, isActive: true }, select: { email: true } });
  return users.map((u) => u.email);
}

/** The scopes an admin assigns holders for, by level. */
export async function scopesFor(level: OrgRoleLevel): Promise<{ id: string; name: string }[]> {
  switch (level) {
    case "ORGANIZATION":
      return [{ id: ORG_SCOPE, name: "Whole organisation" }];
    case "REGION":
      return db.region.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
    case "SITE":
      return db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
    case "DEPARTMENT":
      return (await db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, site: { select: { name: true } } } })).map((d) => ({
        id: d.id,
        name: d.site ? `${d.name} (${d.site.name})` : d.name,
      }));
    case "GROUP":
      return db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  }
}
