"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { beyond, grantsOfRoles, rightsText } from "@/lib/auth/rights-ceiling";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, zOptionalText, zText, type FormState } from "@/lib/form";
import { isSetupRight, MODULES } from "@/lib/permissions";

const RoleSchema = z.object({ name: zText(), description: zOptionalText() });
const SCOPES = ["ALL", "SITE", "GROUP", "OWN"] as const;

export async function saveRole(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const raw = formToObject(formData);
  const parsed = RoleSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  if (id) {
    const existing = await db.role.findUnique({ where: { id } });
    if (existing?.isSystem) return { error: "System roles cannot be changed." };
  }

  // Each cell is posted as perm:<module>:<action> = scope (or empty for no access).
  const grants: { module: string; action: string; scope: (typeof SCOPES)[number] }[] = [];
  for (const [module, actions] of Object.entries(MODULES)) {
    for (const action of actions) {
      const value = raw[`perm:${module}:${action}`];
      // Setup is given for the whole desk or not at all.
      if (isSetupRight(module) && value !== "ALL") continue;
      if (typeof value === "string" && (SCOPES as readonly string[]).includes(value)) {
        grants.push({ module, action, scope: value as (typeof SCOPES)[number] });
      }
    }
  }

  // SEC-33: a role gets only rights its editor holds, and a role with rights the editor lacks is
  // left alone (or the Users right could add every right to its own role, or strip an
  // administrator's).
  if (id) {
    const held = beyond(await grantsOfRoles([id]), admin.grants);
    if (held.length) return { error: `This role has rights you do not have (${rightsText(held)}), so only someone who holds those rights can change it.` };
  }
  const more = beyond(grants, admin.grants);
  if (more.length) return { error: `You cannot give a role rights you do not have yourself (${rightsText(more)}).` };

  try {
    const role = await db.$transaction(async (tx) => {
      const r = id
        ? await tx.role.update({ where: { id }, data: parsed.data })
        : await tx.role.create({ data: parsed.data });
      await tx.rolePermission.deleteMany({ where: { roleId: r.id } });
      await tx.rolePermission.createMany({ data: grants.map((g) => ({ ...g, roleId: r.id })) });
      return r;
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Role", entityId: role.id, changes: { ...parsed.data, grants } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/roles");
  redirect("/admin/roles");
}

export async function deleteRole(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const role = await db.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) return { error: "Role not found." };
  if (role.isSystem) return { error: "System roles cannot be deleted." };
  if (role._count.users) return { error: `This role is assigned to ${role._count.users} user(s).` };
  await db.role.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Role", entityId: id });
  revalidatePath("/admin/roles");
  redirect("/admin/roles");
}
