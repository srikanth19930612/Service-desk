// The values each colour field offers: the lookups the records point at, or (Phase 232) a fixed set
// the record keeps itself (a problem's status, a release's stage).
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { ROW_COLOUR_LISTS, type RowColourList } from "@/lib/row-colours";

export type ColourValue = { id: string; name: string; active: boolean };

const named = { select: { id: true, name: true, isActive: true } } as const;
const ordered = [{ sortOrder: "asc" as const }, { name: "asc" as const }];

async function valuesOf(list: RowColourList, field: string): Promise<ColourValue[]> {
  // Fixed sets: always on.
  if (list === "problems" && field === "status") return PROBLEM_STATUSES.map((s) => ({ id: s, name: PROBLEM_STATUS_LABEL[s].label, active: true }));
  if (list === "releases" && field === "stage") return RELEASE_STAGES.map((s) => ({ id: s.key, name: s.label, active: true }));
  const rows: { id: string; name: string; isActive: boolean }[] =
    field === "status"
      ? await db.status.findMany({ orderBy: ordered, ...named })
      : field === "priority"
        ? await db.priority.findMany({ orderBy: ordered, ...named })
        : field === "category"
          ? await db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named })
          : field === "level"
            ? await db.level.findMany({ orderBy: ordered, ...named })
            : field === "changeType"
              ? await db.changeType.findMany({ orderBy: [{ name: "asc" }], ...named })
              : field === "type"
                ? await db.releaseType.findMany({ orderBy: ordered, ...named })
                : field === "impact"
                  ? await db.impact.findMany({ orderBy: ordered, ...named })
                  : field === "template" && list === "releases"
                    ? await db.releaseTemplate.findMany({ orderBy: ordered, ...named })
                    : field === "risk"
                      ? await db.changeRisk.findMany({ orderBy: ordered, ...named })
                      : [];
  return rows.map((r) => ({ id: r.id, name: r.name, active: r.isActive }));
}

/** Every field the list colours by, with its values. */
export async function colourValuesFor(list: RowColourList): Promise<Record<string, ColourValue[]>> {
  const fields = ROW_COLOUR_LISTS[list].map((f) => f.key);
  const all = await Promise.all(fields.map((f) => valuesOf(list, f)));
  return Object.fromEntries(fields.map((f, i) => [f, all[i]]));
}
