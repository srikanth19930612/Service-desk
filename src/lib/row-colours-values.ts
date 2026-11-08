// The values each colour field offers (the lookups the maintenance schedules point at).
import { db } from "@/lib/db";
import { ROW_COLOUR_LISTS, type RowColourList } from "@/lib/row-colours";

export type ColourValue = { id: string; name: string; active: boolean };

const named = { select: { id: true, name: true, isActive: true } } as const;

async function valuesOf(field: string): Promise<ColourValue[]> {
  const rows: { id: string; name: string; isActive: boolean }[] =
    field === "status"
      ? await db.status.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named })
      : field === "priority"
        ? await db.priority.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named })
        : field === "category"
          ? await db.category.findMany({ orderBy: [{ name: "asc" }], ...named })
          : field === "level"
            ? await db.level.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named })
            : field === "changeType"
              ? await db.changeType.findMany({ orderBy: [{ name: "asc" }], ...named })
              : [];
  return rows.map((r) => ({ id: r.id, name: r.name, active: r.isActive }));
}

/** Every field the list colours by, with its values. */
export async function colourValuesFor(list: RowColourList): Promise<Record<string, ColourValue[]>> {
  const fields = ROW_COLOUR_LISTS[list].map((f) => f.key);
  const all = await Promise.all(fields.map(valuesOf));
  return Object.fromEntries(fields.map((f, i) => [f, all[i]]));
}
