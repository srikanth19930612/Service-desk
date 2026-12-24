"use server";

import { revalidatePath } from "next/cache";
import { isKeyLife, isScope, keyEnd, newKey } from "@/lib/api/keys";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

const PATH = "/admin/api-keys";

/** What the form gets back: the usual state and, once, the key that was made. */
export type KeyFormState = (NonNullable<FormState> & { key?: string }) | undefined;

export async function createKey(_: KeyFormState, formData: FormData): Promise<KeyFormState> {
  const admin = await requireAdmin("admin.users");
  const name = String(formData.get("name") ?? "").trim();
  const userId = String(formData.get("userId") ?? "");
  const scopes = [...new Set(formData.getAll("scopes").map(String))];
  const life = String(formData.get("life") ?? "");
  const fieldErrors: Record<string, string[]> = {};
  if (!name || name.length > 80) fieldErrors.name = ["Give the key a name of up to 80 characters."];
  if (!scopes.length || !scopes.every(isScope)) fieldErrors.scopes = ["Tick what the key may do."];
  if (!isKeyLife(life)) fieldErrors.life = ["Choose how long the key lasts."];
  const person = userId ? await db.user.findFirst({ where: { id: userId, userType: "TECHNICIAN", isActive: true }, select: { id: true, name: true } }) : null;
  if (!person) fieldErrors.userId = ["Choose an active technician."];
  if (Object.keys(fieldErrors).length || !person || !isKeyLife(life)) return { fieldErrors };

  const made = newKey();
  const expiresAt = keyEnd(life);
  const row = await db.apiKey.create({ data: { name, prefix: made.prefix, hash: made.hash, scopes, userId: person.id, createdById: admin.id, expiresAt } });
  // The key itself is never written anywhere: the log keeps how it starts.
  await audit({ actorId: admin.id, action: "create", entityType: "ApiKey", entityId: row.id, changes: { name, startsWith: made.prefix, scopes, actsAs: person.name, expiresAt: expiresAt?.toISOString() ?? null } });
  revalidatePath(PATH);
  return { ok: true, message: "Key created. Copy it now: it is not shown again.", key: made.key };
}

export async function revokeKey(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const row = await db.apiKey.findUnique({ where: { id }, select: { id: true, name: true, prefix: true, revokedAt: true } });
  if (!row) return { error: "That key no longer exists." };
  if (!row.revokedAt) {
    await db.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    await audit({ actorId: admin.id, action: "revoke", entityType: "ApiKey", entityId: id, changes: { name: row.name, startsWith: row.prefix } });
  }
  revalidatePath(PATH);
  return { ok: true, message: "Key revoked." };
}