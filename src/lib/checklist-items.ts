// The checklist item library (Setup > Checklists & Items) and checklists built from it. Items
// are shared: a checklist holds references, so renaming an item or changing its choices shows
// in every checklist that has it, and deleting it takes it out of them. Checklists already on
// requests keep their own copy.
import * as z from "zod";
import { parseCsv, CsvError } from "@/lib/assets/csv";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";

/** A checklist holds at most this many items (as in the reference). */
export const MAX_CHECKLIST_ITEMS = 25;
export const INPUT_LABELS = { NONE: "No additional input", TEXT: "Text field", NUMBER: "Numeric field", RADIO: "Radio button" } as const;
export type InputType = keyof typeof INPUT_LABELS;

export const ItemSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Required." }).max(300, { error: "300 characters at most." }),
    inputType: z.enum(["NONE", "TEXT", "NUMBER", "RADIO"]).default("NONE"),
    /** RADIO choices, one per line (or an array). */
    options: z.preprocess(
      (v) => (typeof v === "string" ? v.split(/\r?\n/) : v ?? []),
      z.array(z.string().trim().max(100, { error: "Options are 100 characters at most." })).transform((a) => [...new Set(a.filter(Boolean))]),
    ),
  })
  .transform((v) => ({ ...v, options: v.inputType === "RADIO" ? v.options : [] }))
  .refine((v) => v.inputType !== "RADIO" || (v.options.length >= 2 && v.options.length <= 20), { path: ["options"], error: "Give 2 to 20 options." });
export type ItemInput = z.infer<typeof ItemSchema>;

export class ChecklistItemError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

async function nameTaken(name: string, exceptId: string | null) {
  const other = await db.checklistItemDef.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  return Boolean(other);
}

export async function saveChecklistItem(id: string | null, input: ItemInput, actorId: string) {
  if (await nameTaken(input.name, id)) throw new ChecklistItemError("An item with this name exists.", { name: ["An item with this name exists."] });
  const row = id ? await db.checklistItemDef.update({ where: { id }, data: input }) : await db.checklistItemDef.create({ data: input });
  await audit({ actorId, action: id ? "update" : "create", entityType: "ChecklistItemDef", entityId: row.id, changes: input });
  return row;
}

/** Deletes an item; it leaves every checklist that had it. Returns how many checklists that was. */
export async function deleteChecklistItem(id: string, actorId: string) {
  const uses = await db.checklistTemplateItem.count({ where: { itemId: id } });
  const done = await db.checklistItemDef.deleteMany({ where: { id } });
  if (done.count) await audit({ actorId, action: "delete", entityType: "ChecklistItemDef", entityId: id, changes: { removedFromChecklists: uses } });
  return uses;
}

const INPUT_WORDS: Record<string, InputType> = {
  "": "NONE",
  none: "NONE",
  "no additional input": "NONE",
  text: "TEXT",
  "text field": "TEXT",
  number: "NUMBER",
  numeric: "NUMBER",
  "numeric field": "NUMBER",
  radio: "RADIO",
  "radio button": "RADIO",
};

/**
 * Items from a CSV file: item name, additional input (none, text, numeric, radio) and, for
 * radio items, the options separated by "|". A first row naming the columns is skipped;
 * names already in the library are left alone.
 */
export async function importChecklistItems(text: string, actorId: string) {
  let rows: string[][];
  try {
    rows = parseCsv(text, 1000);
  } catch (err) {
    if (err instanceof CsvError) throw new ChecklistItemError(err.message);
    throw err;
  }
  if (rows[0] && /^(item )?name$/i.test((rows[0][0] ?? "").trim())) rows = rows.slice(1);
  const errors: string[] = [];
  let created = 0;
  let skipped = 0;
  for (const [i, row] of rows.entries()) {
    const line = i + 1;
    const [name = "", kind = "", options = ""] = row.map((c) => c.trim());
    if (!name && !kind && !options) continue;
    const inputType = INPUT_WORDS[kind.toLowerCase()];
    if (!inputType) {
      errors.push(`Row ${line}: unknown additional input "${kind}".`);
      continue;
    }
    const parsed = ItemSchema.safeParse({ name, inputType, options: options.split("|") });
    if (!parsed.success) {
      errors.push(`Row ${line}: ${parsed.error.issues[0]?.message ?? "not valid"}`);
      continue;
    }
    if (await nameTaken(parsed.data.name, null)) {
      skipped += 1;
      continue;
    }
    await db.checklistItemDef.create({ data: parsed.data });
    created += 1;
  }
  if (created) await audit({ actorId, action: "create", entityType: "ChecklistItemDef", entityId: "import", changes: { created, skipped } });
  return { created, skipped, errors };
}

/**
 * A checklist's items from the names given (one per line in the editor): each name is the
 * library item of that name (any case), or a new item without input. Order is kept, repeats
 * are dropped.
 */
export async function resolveItemNames(names: string[]) {
  const wanted: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const name = raw.trim().slice(0, 300);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    wanted.push(name);
  }
  if (wanted.length > MAX_CHECKLIST_ITEMS) throw new ChecklistItemError(`A checklist has ${MAX_CHECKLIST_ITEMS} items at most.`, { items: [`${MAX_CHECKLIST_ITEMS} items at most.`] });
  const existing = wanted.length ? await db.checklistItemDef.findMany({ where: { OR: wanted.map((n) => ({ name: { equals: n, mode: "insensitive" as const } })) } }) : [];
  const ids: string[] = [];
  for (const name of wanted) {
    const hit = existing.find((e) => e.name.toLowerCase() === name.toLowerCase());
    ids.push(hit ? hit.id : (await db.checklistItemDef.create({ data: { name } })).id);
  }
  return ids;
}

/** Replaces a checklist template's items, in order. */
export async function setTemplateItems(templateId: string, itemIds: string[]) {
  await db.$transaction([
    db.checklistTemplateItem.deleteMany({ where: { templateId } }),
    db.checklistTemplateItem.createMany({ data: itemIds.map((itemId, sortOrder) => ({ templateId, itemId, sortOrder })) }),
  ]);
}
