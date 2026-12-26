"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { logPii } from "@/lib/privacy/pii-log";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { Prisma } from "@/generated/prisma/client";
import { parseCategoryChoices } from "@/lib/requests/category-choices";
import { KEY_PATTERN, parseOptions, type CustomOption } from "@/lib/requests/custom-fields";
import { fieldSlug as slug, readOptions } from "@/lib/requests/field-options";

const TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "SELECT", "MULTI_SELECT", "CHECKBOX"] as const;

const CustomFieldSchema = z.object({
  label: zText(120),
  key: z.string().trim().optional(),
  type: z.enum(TYPES),
  options: z.string().optional(),
  helpText: zOptionalText(300),
  required: zCheckbox,
  showInPortal: zCheckbox,
  /** Phase 490. */
  portalPlacedOnly: zCheckbox,
  followsCategory: zCheckbox,
  holdsPii: zCheckbox,
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export async function saveCustomField(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(CustomFieldSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { options: optionText, key: keyInput, followsCategory, ...data } = parsed.data;
  const current = id ? await db.customField.findUnique({ where: { id } }) : null;
  if (id && !current) return { error: "This field no longer exists." };

  // The key is fixed once created: stored values and template settings refer to it.
  const key = current?.key ?? (keyInput ? keyInput : slug(data.label));
  if (!current && !KEY_PATTERN.test(key)) return { fieldErrors: { key: ["Lower-case letters, digits and _ , starting with a letter (up to 40)."] } };
  if (current && current.type !== data.type) return { fieldErrors: { type: ["The type cannot change once the field exists. Add a new field instead."] } };

  let options: CustomOption[] = [];
  if (data.type === "SELECT" || data.type === "MULTI_SELECT") {
    const read = readOptions(optionText ?? "", parseOptions(current?.options));
    if (read.error) return { fieldErrors: { options: [read.error] } };
    if (!read.options.length) return { fieldErrors: { options: ["Add at least one option."] } };
    options = read.options;
  }

  // Phase 490: each category's own choices are kept in Setup > Categories; here they are only switched on (empty) or off (forgotten).
  const follows = followsCategory && options.length > 0;
  const categoryChoices = follows ? (parseCategoryChoices(current?.categoryChoices) ?? {}) : Prisma.DbNull;

  let rowId: string;
  try {
    // A field no longer holding PII is no longer erased either (Privacy settings).
    const privacy = data.holdsPii ? {} : { eraseOnAnonymize: false };
    rowId = await db.$transaction(async (tx) => {
      const row = current ? await tx.customField.update({ where: { id: current.id }, data: { ...data, ...privacy, options, categoryChoices } }) : await tx.customField.create({ data: { ...data, ...privacy, key, options, categoryChoices } });
      // Phase 253: the PII log, with the change.
      if ((current?.holdsPii ?? false) !== data.holdsPii) {
        await logPii({ message: `Request field "${data.label}" ${data.holdsPii ? "marked as holding PII" : "no longer marked as holding PII"}.`, module: "Requests", subModule: "Additional fields", action: "Update", actorId: admin.id }, tx);
      }
      return row.id;
    });
  } catch (err) {
    return dbErrorToState(err, "key");
  }
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "CustomField", entityId: rowId, changes: { key, label: data.label, type: data.type, holdsPii: data.holdsPii, followsCategory: follows, portalPlacedOnly: data.portalPlacedOnly } });
  revalidatePath("/admin/custom-fields");
  redirect("/admin/custom-fields");
}
