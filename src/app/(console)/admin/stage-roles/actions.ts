"use server";

// Setup > Change roles / Release roles.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, zOptionalText, zText, type FormState } from "@/lib/form";
import { stagePermissionsFromForm, type StageModuleKey } from "@/lib/stage-roles";
import { roleFilterFromForm } from "@/lib/role-filter";

const AREA = "admin.helpdesk";
const path = (module: StageModuleKey) => (module === "CHANGE" ? "/admin/change-roles" : "/admin/release-roles");

const RoleSchema = z.object({
  name: zText(100),
  description: zOptionalText(500),
  playedBy: z.enum(["ALL_USERS", "TECHNICIANS"]).default("TECHNICIANS"),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** A key for a new custom role, from its name: role_<slug>, unique in the module. */
async function newKey(module: StageModuleKey, name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "role";
  let key = `role_${slug}`;
  for (let n = 2; await db.stageRole.findUnique({ where: { module_key: { module, key } } }); n++) key = `role_${slug}_${n}`;
  return key;
}

export async function saveStageRole(module: StageModuleKey, id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const raw = formToObject(formData);
  const parsed = RoleSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const permissions = stagePermissionsFromForm(module, formData);
  const existing = id ? await db.stageRole.findUnique({ where: { id } }) : null;
  if (id && (!existing || existing.module !== module)) return { error: "That role no longer exists." };
  const data = {
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    permissions,
    editEarlier: raw.editEarlier === "on",
    ...(module === "RELEASE" ? { addApprovals: raw.addApprovals === "on", deleteApprovals: raw.deleteApprovals === "on" } : {}),
    sortOrder: parsed.data.sortOrder,
    // Who may be given the role, built-in ones too (checked when someone is newly given it).
    userFilter: roleFilterFromForm(formData),
    // Built-in roles keep who may play them (the record's own fields decide that) and stay on.
    ...(existing?.systemKey ? {} : { playedBy: parsed.data.playedBy, isActive: raw.isActive === "on" }),
  };
  try {
    const role = existing ? await db.stageRole.update({ where: { id: existing.id }, data }) : await db.stageRole.create({ data: { ...data, module, key: await newKey(module, data.name) } });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "StageRole", entityId: role.id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(path(module));
  redirect(path(module));
}

export async function deleteStageRole(module: StageModuleKey, id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const role = await db.stageRole.findUnique({ where: { id }, include: { _count: { select: { changeHolders: true, releaseHolders: true } } } });
  if (!role || role.module !== module) return { error: "That role no longer exists." };
  if (role.systemKey) return { error: "Built-in roles can be renamed and changed, not deleted." };
  const held = role._count.changeHolders + role._count.releaseHolders;
  if (held) return { error: `This role is held on ${held} record(s). Take it off them first, or switch it off.` };
  await db.$transaction(async (tx) => {
    // Statuses stop emailing a role that is gone.
    const statuses = await tx.stageStatus.findMany({ where: { module, notifyRoles: { has: role.key } }, select: { id: true, notifyRoles: true } });
    for (const s of statuses) await tx.stageStatus.update({ where: { id: s.id }, data: { notifyRoles: s.notifyRoles.filter((k) => k !== role.key) } });
    await tx.stageRole.delete({ where: { id } });
  });
  await audit({ actorId: admin.id, action: "delete", entityType: "StageRole", entityId: id });
  revalidatePath(path(module));
  redirect(path(module));
}
