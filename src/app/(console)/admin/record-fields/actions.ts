"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import type { RecordFieldModule } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { logPii } from "@/lib/privacy/pii-log";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { RECORD_MODULES } from "@/lib/record-fields";
import { KEY_PATTERN, parseOptions, type CustomOption } from "@/lib/requests/custom-fields";
import { fieldSlug, readOptions } from "@/lib/requests/field-options";

const TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "SELECT", "MULTI_SELECT", "CHECKBOX"] as const;

const Schema = z.object({
  label: zText(120),
  key: z.string().trim().optional(),
  type: z.enum(TYPES),
  options: z.string().optional(),
  helpText: zOptionalText(300),
  required: zCheckbox,
  /** Phase 252: user fields only. */
  holdsPii: zCheckbox,
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

const listPath = (module: RecordFieldModule) => `/admin/record-fields?module=${module}`;

/** `module` is bound for new fields; for existing ones it comes from the stored row. */
export async function saveRecordField(id: string | null, module: RecordFieldModule, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  if (!RECORD_MODULES.some((m) => m.module === module)) return { error: "Unknown module." };
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  const { options: optionText, key: keyInput, ...data } = parsed.data;
  const current = id ? await db.recordField.findUnique({ where: { id } }) : null;
  if (id && !current) return { error: "This field no longer exists." };
  const mod = current?.module ?? module;

  // The key and type are fixed once created: stored values refer to them.
  const key = current?.key ?? (keyInput || fieldSlug(data.label));
  if (!current && !KEY_PATTERN.test(key)) return { fieldErrors: { key: ["Lower-case letters, digits and _ , starting with a letter (up to 40)."] } };
  if (current && current.type !== data.type) return { fieldErrors: { type: ["The type cannot change once the field exists. Add a new field instead."] } };

  // CI fields belong to a CI type (and its sub-types); it is fixed once created.
  let ciTypeId: string | null = current?.ciTypeId ?? null;
  if (mod === "CI" && !current) {
    ciTypeId = String(formData.get("ciTypeId") ?? "") || null;
    if (!ciTypeId || !(await db.ciType.findUnique({ where: { id: ciTypeId }, select: { id: true } }))) return { fieldErrors: { ciTypeId: ["Choose the CI type."] } };
  }

  // Asset fields may belong to one product type (none: every asset); fixed once created too.
  let productTypeId: string | null = current?.productTypeId ?? null;
  if (mod === "ASSET" && !current) {
    productTypeId = String(formData.get("productTypeId") ?? "") || null;
    if (productTypeId && !(await db.productType.findUnique({ where: { id: productTypeId }, select: { id: true } }))) return { fieldErrors: { productTypeId: ["Choose a product type."] } };
  }

  let options: CustomOption[] = [];
  if (data.type === "SELECT" || data.type === "MULTI_SELECT") {
    const read = readOptions(optionText ?? "", parseOptions(current?.options));
    if (read.error) return { fieldErrors: { options: [read.error] } };
    if (!read.options.length) return { fieldErrors: { options: ["Add at least one option."] } };
    options = read.options;
  }

  // Phase 252: only user fields hold PII (Privacy settings); one no longer holding it is not erased either.
  const holdsPii = mod === "USER" && data.holdsPii;
  const fields = { ...data, holdsPii, ...(holdsPii ? {} : { eraseOnAnonymize: false }) };
  let rowId: string;
  try {
    rowId = await db.$transaction(async (tx) => {
      const row = current
        ? await tx.recordField.update({ where: { id: current.id }, data: { ...fields, options } })
        : await tx.recordField.create({ data: { ...fields, module: mod, key, options, ciTypeId: mod === "CI" ? ciTypeId : null, productTypeId: mod === "ASSET" ? productTypeId : null } });
      // Phase 253: the PII log, with the change.
      if ((current?.holdsPii ?? false) !== holdsPii) {
        await logPii({ message: `User field "${data.label}" ${holdsPii ? "marked as holding PII" : "no longer marked as holding PII"}.`, module: "Users", subModule: "Additional fields", action: "Update", actorId: admin.id }, tx);
      }
      return row.id;
    });
  } catch (err) {
    return dbErrorToState(err, "key");
  }
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "RecordField", entityId: rowId, changes: { module: mod, key, label: data.label, type: data.type } });
  revalidatePath("/admin/record-fields");
  // A product type's field goes back to that type's page, where it is listed.
  if (mod === "ASSET" && productTypeId) {
    revalidatePath(`/admin/lookups/product-types/${productTypeId}`);
    redirect(`/admin/lookups/product-types/${productTypeId}#fields`);
  }
  redirect(listPath(mod));
}
