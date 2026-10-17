"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { KEY_PATTERN, parseOptions, type CustomOption } from "@/lib/requests/custom-fields";

const TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "SELECT", "MULTI_SELECT", "CHECKBOX"] as const;

const CustomFieldSchema = z.object({
  label: zText(120),
  key: z.string().trim().optional(),
  type: z.enum(TYPES),
  options: z.string().optional(),
  helpText: zOptionalText(300),
  required: zCheckbox,
  showInPortal: zCheckbox,
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 40);

/**
 * One option per line, "key: Label". Lines without a key get one made from the label, and
 * existing keys are kept so renaming a label never changes stored values.
 */
function readOptions(text: string, existing: CustomOption[]): { options: CustomOption[]; error?: string } {
  const options: CustomOption[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([a-z][a-z0-9_]*)\s*:\s*(.+)$/.exec(line);
    const label = (m ? m[2] : line).trim();
    const key = m ? m[1] : (existing.find((o) => o.label === label)?.key ?? slug(label));
    if (!KEY_PATTERN.test(key)) return { options, error: `Cannot make a key for "${line}". Write it as key: Label.` };
    if (options.some((o) => o.key === key)) return { options, error: `The key "${key}" is used twice.` };
    options.push({ key, label: label.slice(0, 120) });
  }
  if (options.length > 100) return { options, error: "Up to 100 options." };
  return { options };
}

export async function saveCustomField(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(CustomFieldSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { options: optionText, key: keyInput, ...data } = parsed.data;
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

  let rowId: string;
  try {
    rowId = (current ? await db.customField.update({ where: { id: current.id }, data: { ...data, options } }) : await db.customField.create({ data: { ...data, key, options } })).id;
  } catch (err) {
    return dbErrorToState(err, "key");
  }
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "CustomField", entityId: rowId, changes: { key, label: data.label, type: data.type } });
  revalidatePath("/admin/custom-fields");
  redirect("/admin/custom-fields");
}
