"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { scopesFor } from "@/lib/org-roles";

const Schema = z.object({
  name: zText(80),
  level: z.enum(["ORGANIZATION", "REGION", "SITE", "DEPARTMENT", "GROUP"], { error: "Choose a level." }),
  description: zOptionalText(500),
  isActive: zCheckbox,
});
const LIST = "/admin/org-roles";

export async function saveOrgRole(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  let rowId: string;
  try {
    const current = id ? await db.orgRole.findUnique({ where: { id }, select: { level: true } }) : null;
    const row = id ? await db.orgRole.update({ where: { id }, data: parsed.data }) : await db.orgRole.create({ data: parsed.data });
    // Holders belong to scopes of the old level; a level change starts again.
    if (current && current.level !== parsed.data.level) await db.orgRoleHolder.deleteMany({ where: { roleId: row.id } });
    rowId = row.id;
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "OrgRole", entityId: row.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(LIST);
  if (!id) redirect(`${LIST}/${rowId}`);
  return { ok: true, message: "Saved." };
}

export async function deleteOrgRole(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  await db.orgRole.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "OrgRole", entityId: id });
  revalidatePath(LIST);
  redirect(LIST);
}

/** Saves who holds the role in each scope (one select per scope, "holder_<scopeId>"). */
export async function saveHolders(roleId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const role = await db.orgRole.findUnique({ where: { id: roleId } });
  if (!role) return { error: "That role no longer exists." };
  const scopes = await scopesFor(role.level);
  const wanted = scopes.map((s) => ({ scopeId: s.id, userId: String(formData.get(`holder_${s.id}`) ?? "") }));
  const ids = [...new Set(wanted.map((w) => w.userId).filter(Boolean))];
  const valid = new Set((await db.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } })).map((u) => u.id));
  // Phase 284: a scope's current holder, posted back, stays even when switched off since (the form
  // offers them); a new holder must be active.
  const current = new Map((await db.orgRoleHolder.findMany({ where: { roleId }, select: { scopeId: true, userId: true } })).map((h) => [h.scopeId, h.userId]));
  await db.$transaction(async (tx) => {
    for (const w of wanted) {
      if (w.userId && current.get(w.scopeId) === w.userId) continue;
      if (w.userId && valid.has(w.userId)) {
        await tx.orgRoleHolder.upsert({ where: { roleId_scopeId: { roleId, scopeId: w.scopeId } }, create: { roleId, scopeId: w.scopeId, userId: w.userId }, update: { userId: w.userId } });
      } else {
        await tx.orgRoleHolder.deleteMany({ where: { roleId, scopeId: w.scopeId } });
      }
    }
  });
  await audit({ actorId: admin.id, action: "update", entityType: "OrgRole", entityId: roleId, changes: { holders: wanted.filter((w) => w.userId) } });
  revalidatePath(`${LIST}/${roleId}`);
  return { ok: true, message: "Holders saved." };
}
