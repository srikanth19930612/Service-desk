"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { RuleActionsSchema } from "@/lib/requests/rules";

const RuleSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Required." }).max(200),
    description: z.string().trim().max(2000).nullable(),
    kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]).nullable(),
    siteId: z.string().nullable(),
    onCreate: z.boolean(),
    onUpdate: z.boolean(),
    onDelete: z.boolean(),
    executeDuring: z.enum(["ANY", "WITHIN_HOURS", "OUTSIDE_HOURS"]),
    cascade: z.boolean(),
    overrideExisting: z.boolean(),
    isActive: z.boolean(),
    sortOrder: z.number().int().min(0),
    criteria: CriteriaSchema,
    actions: RuleActionsSchema.min(1, { error: "Add at least one action." }),
  })
  .refine((r) => r.onCreate || r.onUpdate || r.onDelete, { path: ["onCreate"], error: "Run the rule on create, on edit, on delete, or several." })
  .refine((r) => !r.actions.some((a) => a.type === "custom" && !a.actionIds.length), { path: ["actions"], error: "Pick the custom actions to run." });

function parseJson(v: unknown) {
  try {
    return JSON.parse(String(v ?? ""));
  } catch {
    return undefined;
  }
}

export async function saveRule(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  const parsed = RuleSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: String(raw.kind ?? "") || null,
    siteId: String(raw.siteId ?? "") || null,
    onCreate: raw.onCreate === "on",
    onUpdate: raw.onUpdate === "on",
    onDelete: raw.onDelete === "on",
    executeDuring: raw.executeDuring ?? "ANY",
    cascade: raw.cascade === "on",
    overrideExisting: raw.overrideExisting === "on",
    isActive: raw.isActive === "on",
    sortOrder: Number(raw.sortOrder || 0),
    criteria: parseJson(raw.criteria),
    actions: parseJson(raw.actions),
  });
  if (!parsed.success) {
    const fe = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    if (fe.criteria) fe.criteria = ["Every condition needs a value."];
    if (fe.actions && !fe.actions[0]?.startsWith("Add") && !fe.actions[0]?.startsWith("Pick")) fe.actions = ["Every action needs its value, recipients, subject, message or custom actions."];
    return { fieldErrors: fe };
  }
  const unknownBr = await unknownCustomFieldError(parsed.data.criteria);
  if (unknownBr) return { fieldErrors: { criteria: [unknownBr] } };
  try {
    const rule = id
      ? await db.businessRule.update({ where: { id }, data: parsed.data })
      : await db.businessRule.create({ data: parsed.data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "BusinessRule", entityId: rule.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/business-rules");
  redirect("/admin/business-rules");
}

export async function deleteRule(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  await db.businessRule.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "BusinessRule", entityId: id });
  revalidatePath("/admin/business-rules");
  redirect("/admin/business-rules");
}
