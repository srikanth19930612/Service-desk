"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { dbErrorToState, parseForm, type FormState } from "@/lib/form";
import { db } from "@/lib/db";
import { LOOKUPS, lookupSchema, PROTECTED_LOOKUPS } from "@/lib/lookups";
import { applyRecordFields, readRecordFieldInput } from "@/lib/record-fields";

function configFor(kind: string) {
  const config = LOOKUPS[kind];
  if (!config) throw new Error(`Unknown lookup: ${kind}`);
  return config;
}

export async function saveLookup(kind: string, id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const config = configFor(kind);
  const user = await requireAdmin(config.area);
  const parsed = parseForm(lookupSchema(config), formData);
  if (!parsed.ok) return parsed.state;
  const invalid = config.validate ? await config.validate(parsed.data as Record<string, unknown>, id) : null;
  if (invalid) return { fieldErrors: Object.fromEntries(Object.entries(invalid).map(([k, v]) => [k, [v]])) };
  // Additional fields, for lists that have them (vendors).
  let data = parsed.data as Record<string, unknown>;
  if (config.recordModule) {
    const stored = id ? ((await config.delegate().findUnique({ where: { id } })) as { customFields?: unknown } | null)?.customFields : {};
    const cf = await applyRecordFields(db, config.recordModule, readRecordFieldInput(formData), stored ?? {});
    if (cf?.errors) return { error: "Check the highlighted fields.", fieldErrors: cf.errors };
    if (cf) data = { ...data, customFields: cf.values };
  }

  try {
    const row = id
      ? await config.delegate().update({ where: { id }, data })
      : await config.delegate().create({ data });
    await audit({
      actorId: user.id,
      action: id ? "update" : "create",
      entityType: `lookup.${kind}`,
      entityId: row.id,
      changes: data as never,
    });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/lookups/${kind}`);
  redirect(`/admin/lookups/${kind}`);
}

export async function deleteLookup(kind: string, id: string): Promise<FormState> {
  const config = configFor(kind);
  const user = await requireAdmin(config.area);
  if (PROTECTED_LOOKUPS.has(kind)) {
    const row = await config.delegate().findUnique({ where: { id } });
    if (row?.systemKey) return { error: "This is a built-in value the system relies on. Rename it or mark it inactive instead." };
  }
  try {
    await config.delegate().delete({ where: { id } });
    await audit({ actorId: user.id, action: "delete", entityType: `lookup.${kind}`, entityId: id });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/lookups/${kind}`);
  redirect(`/admin/lookups/${kind}`);
}
