"use server";

import { revalidatePath } from "next/cache";
import type { MailFilterKind } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { cleanRuleValue, FILTER_KIND_LABEL } from "@/lib/mail/filter";

const PATH = "/admin/mail-filter";

export async function addFilterRule(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const kind = String(formData.get("kind") ?? "") as MailFilterKind;
  if (!(kind in FILTER_KIND_LABEL)) return { fieldErrors: { kind: ["Choose what to match."] } };
  const value = cleanRuleValue(kind, String(formData.get("value") ?? ""));
  if (!value) {
    const hint = kind === "SENDER" ? "Enter an email address." : kind === "DOMAIN" ? "Enter a domain such as example.com." : "Enter the words to look for.";
    return { fieldErrors: { value: [hint] } };
  }
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  const row = await db.mailFilterRule.upsert({ where: { kind_value: { kind, value } }, create: { kind, value, note }, update: { note, isActive: true } });
  await audit({ actorId: admin.id, action: "create", entityType: "MailFilterRule", entityId: row.id, changes: { kind, value } });
  revalidatePath(PATH);
  return { ok: true, message: "Rule added." };
}

export async function toggleFilterRule(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const row = await db.mailFilterRule.findUnique({ where: { id } });
  if (!row) return { error: "That rule no longer exists." };
  await db.mailFilterRule.update({ where: { id }, data: { isActive: !row.isActive } });
  await audit({ actorId: admin.id, action: "update", entityType: "MailFilterRule", entityId: id, changes: { isActive: !row.isActive } });
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteFilterRule(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  await db.mailFilterRule.deleteMany({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "MailFilterRule", entityId: id });
  revalidatePath(PATH);
  return { ok: true };
}
