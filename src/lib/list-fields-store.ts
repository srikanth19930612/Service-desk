// Phase 215: the additional fields a list offers as columns and sorts, and the ids of its records in
// a field's order. Server only.
import type { RecordFieldModule } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ColumnList } from "@/lib/list-columns";
import type { SortDir } from "@/lib/list-table";
import { sortedByField, type ListFieldDef } from "@/lib/list-fields";

/** The lists whose records carry additional fields, with the fields' module. */
// Phase 217: and a project's Tasks tab, whose tasks carry the task module's fields.
const MODULE_OF: Partial<Record<ColumnList, RecordFieldModule>> = { changes: "CHANGE", releases: "RELEASE", problems: "PROBLEM", projects: "PROJECT", purchases: "PURCHASE", projectTasks: "TASK" };
export type FieldList = "changes" | "releases" | "problems" | "projects" | "purchases";

/** Records a sort by a field looks through at most (the view's newest), as the other worked-out sorts. */
export const FIELD_SORT_CANDIDATES = 5000;

/** The list's active additional fields, in Setup's order; none for a list without them. */
export async function listFieldDefs(list: ColumnList): Promise<ListFieldDef[]> {
  const fieldModule = MODULE_OF[list];
  if (!fieldModule) return [];
  return db.recordField.findMany({ where: { module: fieldModule, isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, type: true, options: true } });
}

type Reader = { findMany(args: { where: unknown; orderBy: { number: "desc" }; take: number; select: { id: true; number: true; customFields: true } }): Promise<{ id: string; number: number; customFields: unknown }[]> };

/** The newest FIELD_SORT_CANDIDATES records `where` picks, in the field's order. */
export async function fieldSortIds(list: FieldList, where: object, def: ListFieldDef, dir: SortDir): Promise<string[]> {
  const readers: Record<FieldList, Reader> = {
    changes: db.change as unknown as Reader,
    releases: db.release as unknown as Reader,
    problems: db.problem as unknown as Reader,
    projects: db.project as unknown as Reader,
    purchases: db.purchaseOrder as unknown as Reader,
  };
  const rows = await readers[list].findMany({ where, orderBy: { number: "desc" }, take: FIELD_SORT_CANDIDATES, select: { id: true, number: true, customFields: true } });
  return sortedByField(def, dir, rows);
}
