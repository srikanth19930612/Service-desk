"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { permissionsFromForm, PROJECT_VISIBILITY } from "@/lib/projects/permissions";

const AREA = "admin.assets";
const RoleSchema = z.object({
  name: zText(),
  description: zOptionalText(),
  visibility: z.enum(PROJECT_VISIBILITY.map((v) => v.value) as [string, ...string[]], { error: "Choose what members see." }),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
  isActive: zCheckbox,
});

export async function saveProjectRole(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const parsed = RoleSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const permissions = permissionsFromForm(formData);
  if (!permissions.projects.view) return { fieldErrors: { permissions: ["Holders need at least View on projects."] } };
  const data = { ...parsed.data, visibility: parsed.data.visibility as "ALL_PROJECTS" | "PROJECTS" | "MILESTONES" | "TASKS", permissions };
  try {
    const role = id ? await db.projectRole.update({ where: { id }, data }) : await db.projectRole.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ProjectRole", entityId: role.id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/project-roles");
  redirect("/admin/project-roles");
}

export async function deleteProjectRole(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const role = await db.projectRole.findUnique({ where: { id }, include: { _count: { select: { members: true, templateMembers: true } } } });
  if (!role) return { error: "Role not found." };
  if (role.systemKey) return { error: "Built-in roles can be renamed or switched off, not deleted." };
  if (role._count.members) return { error: `This role is held by ${role._count.members} project member(s). Give them another role first.` };
  // Phase 186: members of project templates hold roles too.
  if (role._count.templateMembers) return { error: `This role is held by ${role._count.templateMembers} project template member(s). Give them another role first.` };
  await db.projectRole.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ProjectRole", entityId: id });
  revalidatePath("/admin/project-roles");
  redirect("/admin/project-roles");
}
