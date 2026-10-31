// A new additional field made from a layout designer (the reference's "New" tab): the template
// page adds a request field (Setup > Additional fields), the task layout page a task field. The
// field then shows as a designer row to place. Keys come from the label, numbered when taken.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { KEY_PATTERN, type CustomOption } from "@/lib/requests/custom-fields";
import { fieldSlug, readOptions } from "@/lib/requests/field-options";

export const DESIGNER_FIELD_TYPES = [
  ["TEXT", "Single line"],
  ["TEXTAREA", "Multi line"],
  ["NUMBER", "Number"],
  ["DATE", "Date"],
  ["SELECT", "Pick list"],
  ["MULTI_SELECT", "Multi-select"],
  ["CHECKBOX", "Checkbox"],
] as const;
type DesignerFieldType = (typeof DESIGNER_FIELD_TYPES)[number][0];

/** The key for a field named `label`: its slug, then "<slug>_2" and so on while taken, within the key pattern. */
export function uniqueFieldKey(label: string, taken: readonly string[]) {
  const base = (fieldSlug(label) || "field").slice(0, 36);
  const lower = new Set(taken.map((k) => k.toLowerCase()));
  for (let n = 1; ; n++) {
    const key = n === 1 ? base : `${base}_${n}`;
    if (!lower.has(key) && KEY_PATTERN.test(key)) return key;
  }
}

const Input = z.object({
  label: z.string().trim().min(1, { error: "Enter a label." }).max(120),
  type: z.enum(DESIGNER_FIELD_TYPES.map(([k]) => k) as [DesignerFieldType, ...DesignerFieldType[]]),
  options: z.string().optional(),
  showInPortal: z.boolean().default(false),
});
export type DesignerFieldInput = z.input<typeof Input>;

export class DesignerFieldError extends Error {
  constructor(
    message: string,
    public fieldErrors: Record<string, string[]>,
  ) {
    super(message);
  }
}

/**
 * Creates the field: a request additional field ("request") or a task one ("task"). A pick list
 * needs its options, one per line. Returns the new field's key and label.
 */
export async function createDesignerField(kind: "request" | "task", input: DesignerFieldInput, actorId: string) {
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new DesignerFieldError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { label, type, showInPortal } = parsed.data;
  let options: CustomOption[] = [];
  if (type === "SELECT" || type === "MULTI_SELECT") {
    const read = readOptions(parsed.data.options ?? "", []);
    if (read.error) throw new DesignerFieldError(read.error, { options: [read.error] });
    if (!read.options.length) throw new DesignerFieldError("Add at least one option.", { options: ["Add at least one option, one per line."] });
    options = read.options;
  }
  const taken = kind === "request" ? (await db.customField.findMany({ select: { key: true } })).map((f) => f.key) : (await db.recordField.findMany({ where: { module: "TASK" }, select: { key: true } })).map((f) => f.key);
  const key = uniqueFieldKey(label, taken);
  const row =
    kind === "request"
      ? await db.customField.create({ data: { key, label, type, options, showInPortal, isActive: true } })
      : await db.recordField.create({ data: { module: "TASK", key, label, type, options, isActive: true } });
  await audit({ actorId, action: "create", entityType: kind === "request" ? "CustomField" : "RecordField", entityId: row.id, changes: { key, label, type, from: "designer" } });
  return { key, label };
}
