"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { ACTION_KIND_LIST, CONFIG_SCHEMAS, type ActionKind } from "@/lib/automation/actions";
import { webhookUrlError } from "@/lib/automation/webhook-url";
import { sealConfigHeaders, testWebhook } from "@/lib/automation/webhooks";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";

const BaseSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(200),
  description: z.string().trim().max(2000).nullable(),
  kind: z.enum(ACTION_KIND_LIST),
  isActive: z.boolean(),
});

function parseJson(v: unknown) {
  try {
    return JSON.parse(String(v ?? ""));
  } catch {
    return undefined;
  }
}

export async function saveAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  const base = BaseSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: raw.kind,
    isActive: raw.isActive === "on",
  });
  if (!base.success) return { fieldErrors: z.flattenError(base.error).fieldErrors as Record<string, string[]> };

  const kind: ActionKind = base.data.kind;
  const config = (parseJson(raw.config) ?? {}) as Record<string, unknown>;
  if (kind === "TIMER") {
    const abort = parseJson(raw.abortWhen);
    config.abortWhen = abort && Array.isArray(abort.conditions) && abort.conditions.length ? abort : null;
  }
  const parsed = CONFIG_SCHEMAS[kind].safeParse(config);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { fieldErrors: { config: [issue?.message && !/^Invalid/.test(issue.message) ? issue.message : "Fill in every part of the action."] } };
  }
  if (kind === "WEBHOOK") {
    const bad = webhookUrlError((parsed.data as { url: string }).url);
    if (bad) return { fieldErrors: { config: [bad] } };
  }
  try {
    // Webhook header values (often API keys) are sealed in the database and its audit trail (SEC-14).
    const config = kind === "WEBHOOK" ? sealConfigHeaders(parsed.data as { headers: { name: string; value: string }[] }) : parsed.data;
    const data = { ...base.data, config };
    const row = id ? await db.customAction.update({ where: { id }, data }) : await db.customAction.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "CustomAction", entityId: row.id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/custom-actions");
  redirect(`/admin/custom-actions?kind=${kind}`);
}

export async function deleteAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const used = await db.trigger.count({ where: { actionIds: { has: id } } });
  if (used) return { error: `This action is used by ${used} trigger${used === 1 ? "" : "s"}. Remove it there first.` };
  await db.customAction.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "CustomAction", entityId: id });
  revalidatePath("/admin/custom-actions");
  redirect("/admin/custom-actions");
}

/** "Send a test": one call with sample values, logged like any other. */
export async function testWebhookAction(id: string): Promise<FormState> {
  await requireAdmin("admin.automation");
  const call = await testWebhook(id);
  revalidatePath(`/admin/custom-actions/${id}`);
  return call.error ? { error: `The test call failed: ${call.error}` } : { ok: true, message: `The endpoint answered ${call.statusCode} in ${call.durationMs} ms.` };
}
